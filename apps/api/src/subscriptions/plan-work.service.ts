import { Inject, Injectable } from '@nestjs/common';
import {
  addDays,
  businessDate,
  businessInstant,
  formatDate,
  formatPaise,
  formatQuantity,
  planProblemLabels,
  type PlanProblem,
} from '@freshfactory/contracts';
import type { Transaction } from '../audit/audit.service.js';
import { balanceOf, tellCustomer } from '../balance/balance.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { lockCustomer } from '../orders/capacity.js';
import { newNumber } from '../orders/numbers.js';
import { toOrderAddress } from '../orders/order-address.js';
import { addEvent } from '../orders/order-changes.js';
import { SettingsService } from '../settings/settings.service.js';
import { extendPlan, findProblem, lockPlaces, packPrice, replan, retryAfter } from './planning.js';

const BATCH = 500;
const WAITING_TRANSACTION = { maxWait: 10_000, timeout: 15_000 };
const dueInclude = {
  subscription: { include: { variant: { include: { product: true } } } },
  slot: true,
  address: true,
} satisfies Prisma.SubscriptionDeliveryInclude;
type DueDelivery = Prisma.SubscriptionDeliveryGetPayload<{ include: typeof dueInclude }>;

/** What happens to plans without anyone asking. Each step can run twice without harm. */
@Injectable()
export class PlanWorkService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // ---- At the cutoff ----

  /** Oldest cutoff first, and then the oldest plan, which is also the one served first. */
  async dueDeliveries(): Promise<string[]> {
    const rows = await this.prisma.subscriptionDelivery.findMany({
      where: { status: 'PLANNED', cutoffAt: { lte: this.clock.now() } },
      orderBy: [{ cutoffAt: 'asc' }, { subscription: { createdAt: 'asc' } }],
      take: BATCH,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /** Turns a planned delivery into an order and charges the balance, in one step or not at all. */
  async order(id: string): Promise<void> {
    const customerId = await this.customerOfDelivery(id);
    const { deliveryFeePaise } = await this.settings.getOrders();
    await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, customerId);
      const delivery = await tx.subscriptionDelivery.findUniqueOrThrow({
        where: { id },
        include: dueInclude,
      });
      const now = this.clock.now();
      if (delivery.status !== 'PLANNED' || delivery.cutoffAt > now) return;

      const date = fromDateColumn(delivery.date);
      const { variantId } = delivery.subscription;
      const { slotId, addressId, quantity, slot } = delivery;
      await lockPlaces(tx, { slotId, variantId });
      const problem =
        now >= businessInstant(date, slot.startMinute)
          ? 'TOO_LATE'
          : await findProblem(tx, { variantId, quantity, slotId, addressId, date }, now, {
              isHeld: delivery.problem === null,
              exceptId: id,
            });
      if (problem) return this.miss(tx, delivery, problem, now);

      // The price at the cutoff counts, even if this runs a little later.
      const pricePaise = await packPrice(tx, variantId, delivery.cutoffAt);
      if (pricePaise === null) return this.miss(tx, delivery, 'UNAVAILABLE', now);
      const subtotalPaise = pricePaise * quantity;
      const totalPaise = subtotalPaise + deliveryFeePaise;
      if ((await balanceOf(tx, customerId)) < totalPaise) {
        return this.miss(tx, delivery, 'LOW_BALANCE', now);
      }
      await this.charge(tx, delivery, { pricePaise, subtotalPaise, deliveryFeePaise }, now);
      await this.warnLowBalance(tx, customerId, now);
    }, WAITING_TRANSACTION);
  }

  private async charge(
    tx: Transaction,
    delivery: DueDelivery,
    price: { pricePaise: number; subtotalPaise: number; deliveryFeePaise: number },
    now: Date,
  ): Promise<void> {
    const { id, subscription, slot, quantity } = delivery;
    const { customerId, variant } = subscription;
    const { pricePaise, subtotalPaise, deliveryFeePaise } = price;
    const totalPaise = subtotalPaise + deliveryFeePaise;
    // Checked before charging, and an address in use cannot be deleted.
    if (!delivery.address) throw new Error('A delivery needs an address.');
    const order = await tx.customerOrder.create({
      data: {
        number: newNumber('FF'),
        customerId,
        checkoutKey: id,
        planDeliveryId: id,
        status: 'CONFIRMED',
        slotId: slot.id,
        deliveryDate: delivery.date,
        slotName: slot.name,
        startMinute: slot.startMinute,
        endMinute: slot.endMinute,
        cutoffAt: delivery.cutoffAt,
        address: toOrderAddress(delivery.address),
        subtotalPaise,
        deliveryFeePaise,
        totalPaise,
        placedAt: now,
        payBy: now,
        items: {
          create: {
            productId: variant.productId,
            variantId: variant.id,
            productName: variant.product.name,
            sku: variant.sku,
            size: variant.size,
            unit: variant.product.unit,
            quantity,
            pricePaise,
          },
        },
      },
    });
    await tx.ledgerEntry.create({
      data: {
        customerId,
        orderId: order.id,
        account: 'BALANCE',
        type: 'DELIVERY',
        amountPaise: -totalPaise,
        createdAt: now,
      },
    });
    await addEvent(tx, order.id, 'FROM_PLAN', now);
    await tx.subscriptionDelivery.update({
      where: { id },
      data: { status: 'ORDERED', problem: null, retryAt: null },
    });
    await tx.subscription.update({ where: { id: subscription.id }, data: { missedInRow: 0 } });
  }

  /** Nothing is charged. Too many missed for lack of money pause the plan. */
  private async miss(
    tx: Transaction,
    { id, date, subscription }: DueDelivery,
    problem: PlanProblem,
    now: Date,
  ): Promise<void> {
    await tx.subscriptionDelivery.update({
      where: { id },
      data: { status: 'MISSED', problem, retryAt: null },
    });
    const { id: planId, customerId, number } = subscription;
    const day = formatDate(fromDateColumn(date));
    let text = `${planProblemLabels[problem]}. You were not charged.`;
    if (problem === 'LOW_BALANCE') {
      const plan = await tx.subscription.update({
        where: { id: planId },
        data: { missedInRow: { increment: 1 } },
      });
      text += ' Add money to receive the next one.';
      const { maxMissed } = await this.settings.getSubscriptions();
      if (plan.status === 'ACTIVE' && plan.missedInRow >= maxMissed) {
        const paused = await tx.subscription.update({
          where: { id: planId },
          data: { status: 'PAUSED', plannedUntil: null },
        });
        await replan(tx, paused, now, 0);
        text = `${planProblemLabels[problem]}. This happened ${plan.missedInRow} times in a row, so your plan is paused. Add money and start it again when you are ready.`;
      }
    }
    await tellCustomer(tx, customerId, now, `No delivery on ${day} (${number})`, text, planId);
  }

  /** One message until money is added, not one per delivery. */
  private async warnLowBalance(tx: Transaction, customerId: string, now: Date): Promise<void> {
    const customer = await tx.customer.findUniqueOrThrow({ where: { id: customerId } });
    if (customer.lowBalanceToldAt) return;
    const { lowBalanceDeliveries } = await this.settings.getSubscriptions();
    const { deliveryFeePaise } = await this.settings.getOrders();
    const coming = await tx.subscriptionDelivery.findMany({
      where: { subscription: { customerId }, status: 'PLANNED', problem: null },
      orderBy: { cutoffAt: 'asc' },
      take: lowBalanceDeliveries,
      include: { subscription: { select: { variantId: true } } },
    });
    let needed = 0;
    for (const { subscription, quantity } of coming) {
      const price = (await packPrice(tx, subscription.variantId, now)) ?? 0;
      needed += price * quantity + deliveryFeePaise;
    }
    const balance = await balanceOf(tx, customerId);
    if (balance >= needed) return;
    await tx.customer.update({ where: { id: customerId }, data: { lowBalanceToldAt: now } });
    await tellCustomer(
      tx,
      customerId,
      now,
      'Your balance is low',
      `You have ${formatPaise(balance)}. Your next ${coming.length === 1 ? 'delivery needs' : `${coming.length} deliveries need`} ${formatPaise(needed)}. Add money so none are missed.`,
    );
  }

  // ---- Ahead of time ----

  async plansToExtend(): Promise<string[]> {
    const { bookingWindowDays } = await this.settings.getDelivery();
    const lastDate = toDateColumn(addDays(businessDate(this.clock.now()), bookingWindowDays));
    const rows = await this.prisma.subscription.findMany({
      where: {
        status: 'ACTIVE',
        OR: [{ plannedUntil: null }, { plannedUntil: { lt: lastDate } }],
      },
      // The oldest plans get their place first.
      orderBy: { createdAt: 'asc' },
      take: BATCH,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async extend(id: string): Promise<void> {
    const { bookingWindowDays } = await this.settings.getDelivery();
    const { customerId } = await this.prisma.subscription.findUniqueOrThrow({ where: { id } });
    await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, customerId);
      const plan = await tx.subscription.findUniqueOrThrow({ where: { id } });
      await extendPlan(tx, plan, this.clock.now(), bookingWindowDays);
    }, WAITING_TRANSACTION);
  }

  /** Deliveries without a place. One may have become free. */
  async waitingDeliveries(): Promise<string[]> {
    const now = this.clock.now();
    const rows = await this.prisma.subscriptionDelivery.findMany({
      where: { status: 'PLANNED', retryAt: { lte: now }, cutoffAt: { gt: now } },
      orderBy: [{ subscription: { createdAt: 'asc' } }, { date: 'asc' }],
      take: BATCH,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async retry(id: string): Promise<void> {
    const customerId = await this.customerOfDelivery(id);
    await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, customerId);
      const delivery = await tx.subscriptionDelivery.findUnique({
        where: { id },
        include: { subscription: { select: { variantId: true } } },
      });
      const now = this.clock.now();
      if (delivery?.status !== 'PLANNED' || !delivery.problem) return;
      const { variantId } = delivery.subscription;
      await lockPlaces(tx, { slotId: delivery.slotId, variantId });
      const wanted = { ...delivery, variantId, date: fromDateColumn(delivery.date) };
      const problem = await findProblem(tx, wanted, now, { exceptId: id });
      await tx.subscriptionDelivery.update({ where: { id }, data: retryAfter(problem, now) });
    }, WAITING_TRANSACTION);
  }

  // ---- Messages ----

  async dueReminders(): Promise<string[]> {
    const rows = await this.prisma.subscription.findMany({
      where: { status: 'ACTIVE', remindAt: { lte: this.clock.now() } },
      take: BATCH,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async remind(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const now = this.clock.now();
      // Claimed first, so two servers do not both send it.
      const { count } = await tx.subscription.updateMany({
        where: { id, status: 'ACTIVE', remindAt: { lte: now } },
        data: { remindAt: null },
      });
      if (count === 0) return;
      const plan = await tx.subscription.findUniqueOrThrow({ where: { id } });
      if (!plan.resumeOn) return;
      const day = formatDate(fromDateColumn(plan.resumeOn));
      const text = `Your plan ${plan.number} starts again on ${day}. Open it to change this.`;
      await tellCustomer(tx, plan.customerId, now, 'Your deliveries start again soon', text, id);
    });
  }

  async newPrices(): Promise<string[]> {
    const rows = await this.prisma.variantPrice.findMany({
      where: { announcedAt: null },
      take: BATCH,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /** Tells everyone with a plan for this pack that its price changes. */
  async announcePrice(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const now = this.clock.now();
      const { count } = await tx.variantPrice.updateMany({
        where: { id, announcedAt: null },
        data: { announcedAt: now },
      });
      if (count === 0) return;
      const price = await tx.variantPrice.findUniqueOrThrow({
        where: { id },
        include: { variant: { include: { product: true } } },
      });
      const before = await tx.variantPrice.findFirst({
        where: { variantId: price.variantId, startsAt: { lt: price.startsAt } },
        orderBy: { startsAt: 'desc' },
      });
      if (!before || before.pricePaise === price.pricePaise) return;
      const plans = await tx.subscription.findMany({
        where: { variantId: price.variantId, status: { not: 'CANCELLED' } },
        distinct: ['customerId'],
        select: { id: true, customerId: true },
      });
      const { product, size } = price.variant;
      const name = `${product.name}, ${formatQuantity(size, product.unit)}`;
      const when =
        price.startsAt > now ? `From ${formatDate(businessDate(price.startsAt))}` : 'From now';
      for (const plan of plans) {
        await tellCustomer(
          tx,
          plan.customerId,
          now,
          `New price for ${product.name}`,
          `${when}, ${name} costs ${formatPaise(price.pricePaise)} instead of ${formatPaise(before.pricePaise)}. Each delivery uses the price at its cutoff. You can change or cancel your plan at any time.`,
          plan.id,
        );
      }
    });
  }

  private async customerOfDelivery(id: string): Promise<string> {
    const { subscription } = await this.prisma.subscriptionDelivery.findUniqueOrThrow({
      where: { id },
      select: { subscription: { select: { customerId: true } } },
    });
    return subscription.customerId;
  }
}
