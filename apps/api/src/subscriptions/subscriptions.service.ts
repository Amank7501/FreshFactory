import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  addDays,
  businessDate,
  businessInstant,
  type AdminSubscription,
  type AdminSubscriptionSummary,
  type ChangeDelivery,
  type CreateSubscription,
  type Pause,
  type PlanDelivery,
  type PlanProblem,
  type Subscription,
  type SubscriptionFilter,
  type SubscriptionSummary,
  type UpdateSubscription,
} from '@freshfactory/contracts';
import { AuditService, type Transaction } from '../audit/audit.service.js';
import { allowAction } from '../common/action-limiter.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { ENV, isPrepaidOpen, type Env } from '../config/env.js';
import { customerMatches } from '../customers/customer-search.js';
import { CustomersService } from '../customers/customers.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma, Subscription as Plan } from '../generated/prisma/client.js';
import { lockCustomer } from '../orders/capacity.js';
import { newNumber } from '../orders/numbers.js';
import { toOrderAddress } from '../orders/order-address.js';
import { SettingsService } from '../settings/settings.service.js';
import type { Actor } from '../staff/staff.service.js';
import { findProblem, lockPlaces, packPrice, replan, retryAfter } from './planning.js';

const PAGE_SIZE = 50;
const PAST_DELIVERIES = 30;
const MAX_PLANS = 20;
const MAX_START_DAYS = 60;
/** A reminder goes out this long before deliveries start again, in the morning. */
const REMIND_DAYS = 2;
const REMIND_MINUTE = 10 * 60;
const CREATE_LIMIT = { max: 20, windowSeconds: 3600 };
const WAITING_TRANSACTION = { maxWait: 10_000, timeout: 15_000 };

/** A customer acts on their own plans. Staff act on any plan and give a reason. */
export type PlanActor = { customerId: string } | { staff: Actor; reason: string };

const deliveryInclude = {
  slot: true,
  order: { select: { id: true, number: true, status: true } },
} satisfies Prisma.SubscriptionDeliveryInclude;

@Injectable()
export class SubscriptionsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(CustomersService) private readonly customers: CustomersService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // ---- Reading ----

  async list(customerId: string): Promise<{ items: SubscriptionSummary[]; nextCursor: null }> {
    const rows = await this.prisma.subscription.findMany({
      where: { customerId },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: PAGE_SIZE,
      include: this.summaryInclude(),
    });
    return { items: await Promise.all(rows.map((row) => this.toSummary(row))), nextCursor: null };
  }

  async listAll({ search, status, cursor }: SubscriptionFilter): Promise<{
    items: AdminSubscriptionSummary[];
    nextCursor: string | null;
  }> {
    const rows = await this.prisma.subscription.findMany({
      where: {
        status,
        OR: search
          ? [{ number: { contains: search.toUpperCase() } }, { customer: customerMatches(search) }]
          : undefined,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PAGE_SIZE + 1,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      include: this.summaryInclude(),
    });
    const page = rows.slice(0, PAGE_SIZE);
    const items = await Promise.all(
      page.map(async (row) => ({
        ...(await this.toSummary(row)),
        customerId: row.customerId,
        customerName: row.customer.name,
      })),
    );
    return { items, nextCursor: rows.length > PAGE_SIZE ? page.at(-1)!.id : null };
  }

  /** With a customer ID, another customer's plan is simply not found. */
  async get(id: string, customerId?: string): Promise<AdminSubscription> {
    const row = await this.prisma.subscription.findFirst({
      where: { id, customerId },
      include: { ...this.summaryInclude(), slot: true, address: true },
    });
    if (!row) throw new NotFoundException('Plan not found.');
    const now = this.clock.now();
    const today = toDateColumn(businessDate(now));
    const past = await this.prisma.subscriptionDelivery.findMany({
      where: { subscriptionId: id, date: { lt: today } },
      orderBy: { date: 'desc' },
      take: PAST_DELIVERIES,
      include: deliveryInclude,
    });
    const summary = await this.toSummary(row);
    const { deliveryFeePaise } = await this.settings.getOrders();
    const { pricePaise } = summary.product;
    return {
      ...summary,
      customerId: row.customerId,
      customerName: row.customer.name,
      slotId: row.slotId,
      slotName: row.slot.name,
      startMinute: row.slot.startMinute,
      endMinute: row.slot.endMinute,
      addressId: row.addressId,
      address: row.address && toOrderAddress(row.address),
      deliveryPaise: pricePaise === null ? null : pricePaise * row.quantity + deliveryFeePaise,
      coming: row.deliveries.map((d) => toDelivery(d, now)),
      past: past.map((d) => toDelivery(d, now)),
    };
  }

  async getOwn(customerId: string, id: string): Promise<Subscription> {
    return this.get(id, customerId);
  }

  private summaryInclude() {
    return {
      customer: { select: { name: true } },
      variant: { include: { product: true } },
      deliveries: {
        where: { date: { gte: toDateColumn(businessDate(this.clock.now())) } },
        orderBy: { date: 'asc' },
        include: deliveryInclude,
      },
    } satisfies Prisma.SubscriptionInclude;
  }

  private async toSummary(
    row: Prisma.SubscriptionGetPayload<{
      include: ReturnType<SubscriptionsService['summaryInclude']>;
    }>,
  ): Promise<SubscriptionSummary> {
    const now = this.clock.now();
    const { variant, deliveries } = row;
    const { product, size } = variant;
    const next = deliveries.find(
      ({ status, order }) =>
        status === 'PLANNED' || (order && !['CANCELLED', 'DELIVERED'].includes(order.status)),
    );
    // A pause that is over is no longer worth showing.
    const isPauseOver = !row.resumeOn || fromDateColumn(row.resumeOn) <= businessDate(now);
    return {
      id: row.id,
      number: row.number,
      status: row.status,
      product: {
        packId: variant.id,
        name: product.name,
        slug: product.slug,
        size,
        unit: product.unit,
        pricePaise: await packPrice(this.prisma, variant.id, now),
      },
      quantity: row.quantity,
      weekdays: row.weekdays,
      startDate: fromDateColumn(row.startDate),
      pausedFrom: isPauseOver ? null : fromDateColumn(row.pausedFrom!),
      resumeOn: isPauseOver ? null : fromDateColumn(row.resumeOn!),
      nextDate: next ? fromDateColumn(next.date) : null,
    };
  }

  // ---- Changing ----

  async create(customerId: string, input: CreateSubscription): Promise<Subscription> {
    this.checkOpen();
    const { name, phone, termsAccepted } = await this.customers.get(customerId);
    if (!name || !phone || !termsAccepted) {
      throw new ForbiddenException('Complete your details before starting a plan.');
    }
    const { requestKey, packId: variantId, startDate, ...choices } = input;
    const now = this.clock.now();
    const today = businessDate(now);
    if (startDate <= today || startDate > addDays(today, MAX_START_DAYS)) {
      throw new BadRequestException(
        `Choose a start date from tomorrow up to ${MAX_START_DAYS} days ahead.`,
      );
    }
    const key = { customerId_requestKey: { customerId, requestKey } };
    const existing = await this.prisma.subscription.findUnique({ where: key });
    if (existing) return this.get(existing.id, customerId);
    if (!(await allowAction(this.prisma, 'start-plan', customerId, CREATE_LIMIT))) {
      throw new HttpException('Too many plans were started. Try again in an hour.', 429);
    }
    const { bookingWindowDays } = await this.settings.getDelivery();

    const id = await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, customerId);
      // Checked again under the lock, because the same request may have arrived twice.
      const repeated = await tx.subscription.findUnique({ where: key });
      if (repeated) return repeated.id;
      const count = await tx.subscription.count({
        where: { customerId, status: { not: 'CANCELLED' } },
      });
      if (count >= MAX_PLANS) throw new ConflictException(`You can have up to ${MAX_PLANS} plans.`);
      if ((await packPrice(tx, variantId, now)) === null) {
        throw new ConflictException('This product is no longer available.');
      }
      await this.checkChoices(tx, customerId, choices);
      const plan = await tx.subscription.create({
        data: {
          ...choices,
          number: newNumber('P'),
          customerId,
          requestKey,
          variantId,
          startDate: toDateColumn(startDate),
          createdAt: now,
        },
      });
      await replan(tx, plan, now, bookingWindowDays);
      return plan.id;
    }, WAITING_TRANSACTION);
    return this.get(id, customerId);
  }

  update(customerId: string, id: string, input: UpdateSubscription): Promise<Subscription> {
    return this.change(id, { customerId }, 'plan.changed', async (tx) => {
      await this.checkChoices(tx, customerId, input);
      return input;
    });
  }

  async pause(actor: PlanActor, id: string, { from, until }: Pause): Promise<AdminSubscription> {
    const { maxPauseDays } = await this.settings.getSubscriptions();
    const now = this.clock.now();
    const today = businessDate(now);
    if (from <= today) throw new BadRequestException('A pause can start tomorrow or later.');
    if (until > addDays(today, maxPauseDays)) {
      throw new BadRequestException(`Deliveries must start again within ${maxPauseDays} days.`);
    }
    const remindAt = businessInstant(addDays(until, -REMIND_DAYS), REMIND_MINUTE);
    return this.change(id, actor, 'plan.paused', (_tx, plan) => {
      if (plan.status === 'PAUSED') throw new ConflictException('This plan is already paused.');
      return {
        pausedFrom: toDateColumn(from),
        resumeOn: toDateColumn(until),
        remindAt: remindAt > now ? remindAt : null,
      };
    });
  }

  resume(customerId: string, id: string): Promise<AdminSubscription> {
    this.checkOpen();
    return this.change(id, { customerId }, 'plan.resumed', () => ({
      status: 'ACTIVE',
      pausedFrom: null,
      resumeOn: null,
      remindAt: null,
      missedInRow: 0,
    }));
  }

  /** Deliveries past their cutoff still arrive. */
  cancel(actor: PlanActor, id: string): Promise<AdminSubscription> {
    return this.change(id, actor, 'plan.cancelled', () => ({
      status: 'CANCELLED',
      cancelledAt: this.clock.now(),
    }));
  }

  /** Skips one date, brings it back, or changes how much comes that day. */
  async changeDelivery(
    actor: PlanActor,
    id: string,
    date: string,
    { skip, quantity }: ChangeDelivery,
  ): Promise<AdminSubscription> {
    const customerId = await this.ownerOf(id, actor);
    if (quantity) await this.checkQuantity(quantity);
    await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, customerId);
      const delivery = await tx.subscriptionDelivery.findUnique({
        where: { subscriptionId_date: { subscriptionId: id, date: toDateColumn(date) } },
        include: { subscription: true },
      });
      if (!delivery) throw new NotFoundException('There is no delivery on this date.');
      const now = this.clock.now();
      if (!canChange(delivery, now)) {
        throw new ConflictException('The time to change this delivery has passed.');
      }
      const { variantId, number } = delivery.subscription;
      const next = quantity ?? delivery.quantity;
      let problem: PlanProblem | null = null;
      if (!skip) {
        await lockPlaces(tx, { slotId: delivery.slotId, variantId });
        problem = await findProblem(tx, { ...delivery, variantId, quantity: next, date }, now, {
          exceptId: delivery.id,
        });
        // A place that is held must not be lost by asking for more than there is.
        const isHeld = delivery.status === 'PLANNED' && !delivery.problem;
        if (problem === 'NOT_ENOUGH' && isHeld) {
          throw new ConflictException('Not enough is left for this date.');
        }
      }
      await tx.subscriptionDelivery.update({
        where: { id: delivery.id },
        data: {
          status: skip ? 'SKIPPED' : 'PLANNED',
          quantity: next,
          isOwnQuantity: delivery.isOwnQuantity || quantity !== undefined,
          ...retryAfter(problem, now),
        },
      });
      await this.record(tx, actor, skip ? 'plan.date_skipped' : 'plan.date_changed', id, number, {
        date,
      });
    }, WAITING_TRANSACTION);
    return this.get(id);
  }

  // ---- Shared ----

  /** Changes a plan and every delivery that can still change. */
  private async change(
    id: string,
    actor: PlanActor,
    action: string,
    work: (
      tx: Transaction,
      plan: Plan,
    ) => Prisma.SubscriptionUncheckedUpdateInput | Promise<Prisma.SubscriptionUncheckedUpdateInput>,
  ): Promise<AdminSubscription> {
    const customerId = await this.ownerOf(id, actor);
    const { bookingWindowDays } = await this.settings.getDelivery();
    await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, customerId);
      const plan = await tx.subscription.findUniqueOrThrow({ where: { id } });
      if (plan.status === 'CANCELLED') throw new ConflictException('This plan is cancelled.');
      const next = await tx.subscription.update({ where: { id }, data: await work(tx, plan) });
      await replan(tx, next, this.clock.now(), bookingWindowDays);
      await this.record(tx, actor, action, id, plan.number, { planStatus: next.status });
    }, WAITING_TRANSACTION);
    return this.get(id);
  }

  private async ownerOf(id: string, actor: PlanActor): Promise<string> {
    const customerId = 'customerId' in actor ? actor.customerId : undefined;
    const plan = await this.prisma.subscription.findFirst({ where: { id, customerId } });
    if (!plan) throw new NotFoundException('Plan not found.');
    return plan.customerId;
  }

  private checkOpen(): void {
    if (!isPrepaidOpen(this.env)) throw new ServiceUnavailableException('Plans are not open yet.');
  }

  private async checkQuantity(quantity: number): Promise<void> {
    const { maxQuantity } = await this.settings.getOrders();
    if (quantity > maxQuantity) {
      throw new BadRequestException(`Choose ${maxQuantity} or fewer for each delivery.`);
    }
  }

  private async checkChoices(
    tx: Transaction,
    customerId: string,
    { quantity, weekdays, slotId, addressId }: UpdateSubscription,
  ): Promise<void> {
    await this.checkQuantity(quantity);
    const address = await tx.address.findFirst({ where: { id: addressId, customerId } });
    if (!address) throw new BadRequestException('Choose one of your saved addresses.');
    const area = await tx.zonePincode.findUnique({
      where: { pincode: address.pincode },
      include: { zone: true },
    });
    if (!area?.zone.active) throw new ConflictException('We do not deliver to this address yet.');
    const slot = await tx.deliverySlot.findFirst({
      where: { id: slotId, zoneId: area.zoneId, active: true },
    });
    if (!slot) throw new ConflictException('Choose one of the delivery times shown.');
    if (weekdays.some((day) => !slot.weekdays.includes(day))) {
      throw new ConflictException('This delivery time is not offered on every day you chose.');
    }
  }

  /** Only staff changes are audited. A customer changing their own plan needs no record. */
  private async record(
    tx: Transaction,
    actor: PlanActor,
    action: string,
    entityId: string,
    entityLabel: string,
    after: Prisma.InputJsonObject,
  ): Promise<void> {
    if (!('staff' in actor)) return;
    const { staff, reason } = actor;
    await this.audit.record(tx, {
      actorId: staff.id,
      requestId: staff.requestId,
      action,
      entityType: 'subscription',
      entityId,
      entityLabel,
      reason,
      after,
    });
  }
}

const canChange = ({ status, cutoffAt }: { status: string; cutoffAt: Date }, now: Date) =>
  (status === 'PLANNED' || status === 'SKIPPED') && cutoffAt > now;

function toDelivery(
  row: Prisma.SubscriptionDeliveryGetPayload<{ include: typeof deliveryInclude }>,
  now: Date,
): PlanDelivery {
  return {
    date: fromDateColumn(row.date),
    status: row.status,
    quantity: row.quantity,
    slotName: row.slot.name,
    startMinute: row.slot.startMinute,
    endMinute: row.slot.endMinute,
    cutoffAt: row.cutoffAt.toISOString(),
    problem: row.problem as PlanProblem | null,
    order: row.order && { id: row.order.id, number: row.order.number },
    canChange: canChange(row, now),
  };
}
