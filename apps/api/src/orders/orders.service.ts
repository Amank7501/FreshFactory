import { randomInt } from 'node:crypto';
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
  formatPaise,
  lineProblemLabels,
  slotCutoff,
  slotProblem,
  type Order,
  type PlaceOrder,
  type Quote,
  type QuoteInput,
} from '@freshfactory/contracts';
import type { Transaction } from '../audit/audit.service.js';
import { allowAction } from '../common/action-limiter.js';
import { Clock } from '../common/clock.js';
import { toDateColumn } from '../common/dates.js';
import { CustomersService } from '../customers/customers.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import { PAYMENT_GATEWAY, type PaymentGateway } from '../payments/gateway.js';
import { SettingsService } from '../settings/settings.service.js';
import { bookedPlaces, dayKey, lockCustomer, lockProducts, lockZone } from './capacity.js';
import { addEvent, cancelOrder, replaceOrder } from './order-changes.js';
import { orderInclude, toOrder } from './order-view.js';
import { priceCart } from './price-cart.js';

const PAGE_SIZE = 20;
const ORDER_LIMIT = { max: 30, windowSeconds: 3600 };
/** Orders for a popular slot wait for each other, so they get longer than the default 5 seconds. */
const WAITING_TRANSACTION = { maxWait: 10_000, timeout: 15_000 };
// No letters or digits that are easily confused when read aloud.
const NUMBER_CHARACTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Random, so an order number does not reveal how many orders exist. */
const newOrderNumber = () =>
  `FF-${Array.from({ length: 7 }, () => NUMBER_CHARACTERS[randomInt(NUMBER_CHARACTERS.length)]).join('')}`;

@Injectable()
export class OrdersService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(CustomersService) private readonly customers: CustomersService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway | null,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async quote({ items, date }: QuoteInput): Promise<Quote> {
    const settings = await this.settings.getOrders();
    return (await priceCart(this.prisma, items, date, this.clock.now(), settings)).quote;
  }

  async list(
    customerId: string,
    cursor?: string,
  ): Promise<{ items: Order[]; nextCursor: string | null }> {
    const rows = await this.prisma.customerOrder.findMany({
      where: { customerId },
      orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
      take: PAGE_SIZE + 1,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      include: orderInclude,
    });
    const page = rows.slice(0, PAGE_SIZE);
    const now = this.clock.now();
    return {
      items: page.map((row) => toOrder(row, now)),
      nextCursor: rows.length > PAGE_SIZE ? page.at(-1)!.id : null,
    };
  }

  /** Every query includes the customer ID, so another customer's order is simply not found. */
  async get(customerId: string, id: string, tx: Transaction = this.prisma): Promise<Order> {
    const row = await tx.customerOrder.findFirst({
      where: { id, customerId },
      include: orderInclude,
    });
    if (!row) throw new NotFoundException('Order not found.');
    return toOrder(row, this.clock.now());
  }

  async place(customerId: string, input: PlaceOrder): Promise<Order> {
    if (!this.gateway) throw new ServiceUnavailableException('Ordering is not open yet.');
    const { name, phone, termsAccepted } = await this.customers.get(customerId);
    if (!name || !phone || !termsAccepted) {
      throw new ForbiddenException('Complete your details before ordering.');
    }
    const existing = await this.findByKey(this.prisma, customerId, input.checkoutKey);
    if (existing) return this.get(customerId, existing.id);
    if (!(await allowAction(this.prisma, 'place-order', customerId, ORDER_LIMIT))) {
      throw new HttpException('Too many orders were started. Try again in an hour.', 429);
    }
    const settings = await this.settings.getOrders();
    const { bookingWindowDays } = await this.settings.getDelivery();

    return this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, customerId);
      // Checked again under the lock, because the same request may have arrived twice.
      const repeated = await this.findByKey(tx, customerId, input.checkoutKey);
      if (repeated) return this.get(customerId, repeated.id, tx);

      const address = await tx.address.findFirst({ where: { id: input.addressId, customerId } });
      if (!address) throw new BadRequestException('Choose one of your saved addresses.');
      const area = await tx.zonePincode.findUnique({ where: { pincode: address.pincode } });
      const variants = await tx.productVariant.findMany({
        where: { id: { in: input.items.map((i) => i.packId) } },
        select: { productId: true },
      });

      // From here, nobody else can take the same places or change these products.
      if (area) await lockZone(tx, area.zoneId);
      await lockProducts(tx, [...new Set(variants.map((v) => v.productId))]);
      const now = this.clock.now();

      // Released first, so a customer's own older attempt does not use up the last place.
      const unpaid = await tx.customerOrder.findFirst({
        where: { customerId, status: 'AWAITING_PAYMENT' },
      });
      if (unpaid) await replaceOrder(tx, unpaid, now);

      const slot = await this.checkSlot(tx, address.pincode, input, now, bookingWindowDays);
      const { quote, items } = await priceCart(tx, input.items, input.date, now, settings);
      this.checkQuote(quote, input.expectedTotalPaise);

      const { subtotalPaise, deliveryFeePaise, totalPaise } = quote;
      const { recipientName, line1, line2, landmark, city, pincode, deliveryNotes } = address;
      const { id } = await tx.customerOrder.create({
        data: {
          number: newOrderNumber(),
          customerId,
          checkoutKey: input.checkoutKey,
          slotId: slot.id,
          deliveryDate: toDateColumn(input.date),
          slotName: slot.name,
          startMinute: slot.startMinute,
          endMinute: slot.endMinute,
          cutoffAt: slotCutoff(slot, input.date),
          address: {
            recipientName,
            phone: address.phone,
            line1,
            line2,
            landmark,
            city,
            pincode,
            deliveryNotes,
          },
          subtotalPaise,
          deliveryFeePaise,
          totalPaise,
          placedAt: now,
          payBy: new Date(now.getTime() + settings.paymentMinutes * 60_000),
          items: { create: items },
          payment: { create: { amountPaise: totalPaise } },
        },
      });
      await addEvent(tx, id, 'PLACED', now);
      return this.get(customerId, id, tx);
    }, WAITING_TRANSACTION);
  }

  async cancel(customerId: string, id: string): Promise<Order> {
    const result = await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, customerId);
      const order = await tx.customerOrder.findFirst({
        where: { id, customerId },
        include: { payment: true },
      });
      if (!order) throw new NotFoundException('Order not found.');
      const now = this.clock.now();
      if (order.status !== 'AWAITING_PAYMENT' && order.status !== 'CONFIRMED') {
        throw new ConflictException('This order has already ended.');
      }
      if (now >= order.cutoffAt) {
        throw new ConflictException(
          'The time to cancel has passed. Contact us if there is a problem.',
        );
      }
      await cancelOrder(tx, order, now);
      return this.get(customerId, id, tx);
    });
    this.jobs.wake();
    return result;
  }

  private findByKey(tx: Transaction, customerId: string, checkoutKey: string) {
    return tx.customerOrder.findUnique({
      where: { customerId_checkoutKey: { customerId, checkoutKey } },
      select: { id: true },
    });
  }

  private async checkSlot(
    tx: Transaction,
    pincode: string,
    { slotId, date }: PlaceOrder,
    now: Date,
    windowDays: number,
  ) {
    const area = await tx.zonePincode.findUnique({
      where: { pincode },
      include: { zone: true },
    });
    if (!area?.zone.active) throw new ConflictException('We do not deliver to this address yet.');
    const slot = await tx.deliverySlot.findFirst({
      where: { id: slotId, zoneId: area.zoneId },
      include: { exceptions: { where: { date: toDateColumn(date) } } },
    });
    const today = businessDate(now);
    if (!slot || date <= today || date > addDays(today, windowDays)) {
      throw new ConflictException('Choose one of the delivery times shown.');
    }
    const booked = await bookedPlaces(tx, [slotId], [date], now);
    const problem = slotProblem({
      slot,
      exception: slot.exceptions[0],
      date,
      now,
      booked: booked.get(dayKey(slotId, date)) ?? 0,
    });
    if (problem === 'FULL') {
      throw new ConflictException('This delivery time is now full. Choose another one.');
    }
    if (problem) throw new ConflictException('This delivery time has closed. Choose another one.');
    return slot;
  }

  private checkQuote(quote: Quote, expectedTotalPaise: number): void {
    const line = quote.lines.find((l) => l.problem);
    if (line?.problem) {
      const name = line.product?.name ?? 'An item in your cart';
      throw new ConflictException(`${name}: ${lineProblemLabels[line.problem].toLowerCase()}.`);
    }
    if (!quote.canOrder) {
      throw new ConflictException(
        quote.subtotalPaise < quote.minOrderPaise
          ? `The smallest order is ${formatPaise(quote.minOrderPaise)}.`
          : 'This order is too small to pay online.',
      );
    }
    if (quote.totalPaise !== expectedTotalPaise) {
      throw new ConflictException(
        `The total is now ${formatPaise(quote.totalPaise)}. Check your order and try again.`,
      );
    }
  }
}
