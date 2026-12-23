import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  slotProblem,
  type PaymentStart,
  type TestPayment,
  type VerifyPayment,
} from '@freshfactory/contracts';
import type { Transaction } from '../audit/audit.service.js';
import { addMoney, finishReturn } from '../balance/balance.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { PrismaService } from '../database/prisma.service.js';
import type { CustomerOrder, Payment, Prisma } from '../generated/prisma/client.js';
import { JobsService } from '../jobs/jobs.service.js';
import {
  bookedPlaces,
  dayKey,
  lockCustomer,
  lockProducts,
  lockZone,
  withinDailyLimits,
} from '../orders/capacity.js';
import {
  completeRefund,
  confirmOrder,
  expireOrder,
  returnLatePayment,
} from '../orders/order-changes.js';
import {
  GatewayRefusal,
  PAYMENT_GATEWAY,
  type GatewayPayment,
  type GatewayRefund,
  type PaymentGateway,
} from './gateway.js';
import type { TestGateway } from './test-gateway.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** Banks can take days to report a payment. After this, only a provider message is acted on. */
const GIVE_UP_AFTER = 7 * 24 * HOUR;
const LONG_TRANSACTION = { maxWait: 10_000, timeout: 15_000 };

/** What a customer pays for: an order, or money for their balance. */
export type PaymentTarget = { orderId: string } | { topUpId: string };

const later = (now: Date, ms: number) => new Date(now.getTime() + ms);
/** Asks often at first, then less and less. */
const backoff = (ageMs: number) => Math.min(Math.max(ageMs / 4, MINUTE), 12 * HOUR);

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PAYMENT_GATEWAY) private readonly configuredGateway: PaymentGateway | null,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  private get gateway(): PaymentGateway {
    if (!this.configuredGateway) {
      throw new ServiceUnavailableException('Payments are not set up.');
    }
    return this.configuredGateway;
  }

  // ---- Customer actions ----

  /** Prepares a payment, or returns the same one again when the customer retries. */
  async start(customerId: string, target: PaymentTarget): Promise<PaymentStart> {
    const { payment, isOpen, payBy, number } = await this.find(customerId, target);
    const now = this.clock.now();
    if (!isOpen || payBy <= now) throw new ConflictException('This can no longer be paid.');

    let { gatewayOrderId } = payment;
    if (!gatewayOrderId) {
      const created = await this.createGatewayOrder(payment.amountPaise, number);
      // If two requests raced, both use whichever was saved first.
      await this.prisma.payment.updateMany({
        where: { id: payment.id, gatewayOrderId: null },
        data: { gatewayOrderId: created, startedAt: now, nextCheckAt: later(now, MINUTE) },
      });
      const saved = await this.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
      gatewayOrderId = saved.gatewayOrderId!;
    }
    if (this.gateway.provider === 'test') return { provider: 'test' };
    return {
      provider: 'razorpay',
      keyId: this.gateway.publicKey,
      gatewayOrderId,
      amountPaise: payment.amountPaise,
      secondsLeft: Math.floor((payBy.getTime() - now.getTime()) / 1000),
    };
  }

  /** The browser's word is never enough. It only makes the server ask the provider now. */
  async verify(
    customerId: string,
    target: PaymentTarget,
    { result }: VerifyPayment,
  ): Promise<void> {
    const { payment } = await this.find(customerId, target);
    if (!payment.gatewayOrderId) return;
    if (
      result &&
      !this.gateway.isGenuineResult(payment.gatewayOrderId, result.paymentId, result.signature)
    ) {
      throw new BadRequestException('This payment result is not valid.');
    }
    await this.settle(payment.id);
  }

  async payInTestMode(
    customerId: string,
    target: PaymentTarget,
    outcome: TestPayment['outcome'],
  ): Promise<void> {
    const { payment } = await this.find(customerId, target);
    if (this.gateway.provider !== 'test' || !payment.gatewayOrderId) {
      throw new NotFoundException('Not found.');
    }
    (this.gateway as TestGateway).pay(payment.gatewayOrderId, outcome);
    await this.settle(payment.id);
  }

  /** The customer ID is always part of the search, so another person's payment is not found. */
  private async find(customerId: string, target: PaymentTarget) {
    if ('topUpId' in target) {
      const topUp = await this.prisma.topUp.findFirst({
        where: { id: target.topUpId, customerId },
        include: { payment: true },
      });
      if (!topUp?.payment) throw new NotFoundException('Payment not found.');
      const { payment, payBy, number } = topUp;
      return { payment, payBy, number, isOpen: payment.status !== 'PAID' };
    }
    const order = await this.prisma.customerOrder.findFirst({
      where: { id: target.orderId, customerId },
      include: { payment: true },
    });
    if (!order?.payment) throw new NotFoundException('Order not found.');
    const { payment, payBy, number, status } = order;
    return { payment, payBy, number, isOpen: status === 'AWAITING_PAYMENT' };
  }

  private async createGatewayOrder(amountPaise: number, receipt: string): Promise<string> {
    try {
      return await this.gateway.createOrder({ amountPaise, receipt });
    } catch (error) {
      this.logger.error(`Could not start a payment for ${receipt}: ${messageOf(error)}`);
      throw new ServiceUnavailableException('Payment is not available right now. Try again soon.');
    }
  }

  // ---- The one way a payment is accepted ----

  /**
   * Asks the provider what happened and acts on it. The browser result, provider messages and
   * background checks all end here, and running it many times has the same effect as once.
   */
  async settle(paymentId: string): Promise<void> {
    const payment = await this.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    if (payment.status === 'PAID' || !payment.gatewayOrderId) return;

    const attempts = await this.gateway.listPayments(payment.gatewayOrderId);
    const received = attempts.find((a) => a.status === 'captured');
    if (!received) {
      const isFailed =
        attempts.length > 0 &&
        attempts.every((a) => a.status === 'failed' || a.status === 'refunded');
      await this.checkAgainLater(payment, isFailed ? 'FAILED' : 'PENDING');
      return;
    }
    if (received.amountPaise !== payment.amountPaise || received.currency !== 'INR') {
      this.logger.error(`Payment ${received.id} does not match its order and was not accepted`);
      await this.checkAgainLater(payment, 'PENDING');
      return;
    }
    await this.accept(payment, received);
    this.jobs.wake();
  }

  private async checkAgainLater(payment: Payment, status: 'PENDING' | 'FAILED'): Promise<void> {
    const now = this.clock.now();
    const age = now.getTime() - (payment.startedAt ?? now).getTime();
    await this.prisma.payment.updateMany({
      where: { id: payment.id, status: { not: 'PAID' } },
      data: { status, nextCheckAt: age > GIVE_UP_AFTER ? null : later(now, backoff(age)) },
    });
  }

  private async accept({ id }: Payment, received: GatewayPayment): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, await customerOf(tx, id));
      const current = await tx.payment.findUniqueOrThrow({
        where: { id },
        include: { order: true, topUp: true },
      });
      if (current.status === 'PAID') return;

      const now = this.clock.now();
      const { order, topUp } = current;
      const payment = await tx.payment.update({
        where: { id },
        data: { status: 'PAID', gatewayPaymentId: received.id, paidAt: now, nextCheckAt: null },
      });
      if (topUp) return addMoney(tx, topUp, now);
      if (!order) return;
      const { id: orderId, customerId } = order;
      await tx.ledgerEntry.create({
        data: { customerId, orderId, type: 'PAYMENT', amountPaise: payment.amountPaise },
      });

      const isHeld = order.status === 'AWAITING_PAYMENT' && order.payBy > now;
      const isLate = !isHeld && order.status !== 'CANCELLED';
      if (isHeld || (isLate && (await this.stillFits(tx, order, now)))) {
        await confirmOrder(tx, order, now);
      } else {
        await returnLatePayment(tx, order, payment, now);
      }
    }, LONG_TRANSACTION);
  }

  /** A late payment is accepted only if the order could still be placed for the same time. */
  private async stillFits(tx: Transaction, order: CustomerOrder, now: Date): Promise<boolean> {
    // Confirming an order the customer replaced could charge and deliver twice.
    const replaced = await tx.orderEvent.findFirst({
      where: { orderId: order.id, type: 'REPLACED' },
    });
    if (replaced) return false;

    const items = await tx.orderItem.findMany({ where: { orderId: order.id } });
    const productIds = [...new Set(items.map((i) => i.productId))];
    const { zoneId } = await tx.deliverySlot.findUniqueOrThrow({ where: { id: order.slotId } });
    await lockZone(tx, zoneId);
    await lockProducts(tx, productIds);

    const date = fromDateColumn(order.deliveryDate);
    const onDate = { where: { date: toDateColumn(date) } };
    const slot = await tx.deliverySlot.findUniqueOrThrow({
      where: { id: order.slotId },
      include: { zone: true, exceptions: onDate },
    });
    const booked = await bookedPlaces(tx, [slot.id], [date], now, order.id);
    const problem = slotProblem({
      slot,
      exception: slot.exceptions[0],
      date,
      now,
      booked: booked.get(dayKey(slot.id, date)) ?? 0,
    });
    // The cutoff promised to the customer counts, even if the slot was changed since.
    if (problem || !slot.zone.active || now >= order.cutoffAt) return false;

    return withinDailyLimits(tx, items, date, now, order.id);
  }

  // ---- Provider messages ----

  /** Stores each message once. A repeat is processed again only if the first try did not finish. */
  async handleEvent(event: {
    id: string;
    type: string;
    gatewayOrderId: string | undefined;
    gatewayPaymentId: string | undefined;
  }): Promise<void> {
    const { id, type, gatewayOrderId, gatewayPaymentId } = event;
    await this.prisma.paymentEvent.createMany({ data: [{ id, type }], skipDuplicates: true });
    const stored = await this.prisma.paymentEvent.findUniqueOrThrow({ where: { id } });
    if (stored.processedAt) return;

    if (type.startsWith('refund.')) {
      const refunds = gatewayPaymentId
        ? await this.prisma.refund.findMany({
            where: { payment: { gatewayPaymentId }, status: { not: 'COMPLETED' } },
            select: { id: true },
          })
        : [];
      for (const refund of refunds) await this.processRefund(refund.id);
    } else if (gatewayOrderId) {
      const payment = await this.prisma.payment.findUnique({ where: { gatewayOrderId } });
      if (payment) await this.settle(payment.id);
    }
    await this.prisma.paymentEvent.update({
      where: { id },
      data: { processedAt: this.clock.now() },
    });
  }

  // ---- Background work ----

  async duePayments(): Promise<string[]> {
    const rows = await this.prisma.payment.findMany({
      where: { nextCheckAt: { lte: this.clock.now() }, status: { not: 'PAID' } },
      orderBy: { nextCheckAt: 'asc' },
      take: 50,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /** Keeps a payment that could not be checked from blocking the others. */
  async postponeCheck(id: string): Promise<void> {
    const payment = await this.prisma.payment.findUniqueOrThrow({ where: { id } });
    if (payment.status !== 'PAID') await this.checkAgainLater(payment, payment.status);
  }

  async overdueOrders(): Promise<string[]> {
    const rows = await this.prisma.customerOrder.findMany({
      where: { status: 'AWAITING_PAYMENT', payBy: { lte: this.clock.now() } },
      take: 200,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async expire(orderId: string): Promise<void> {
    const payment = await this.prisma.payment.findUniqueOrThrow({ where: { orderId } });
    try {
      // One last look, in case the money arrived in the final seconds.
      await this.settle(payment.id);
    } catch (error) {
      this.logger.warn(`Expiring an order without a payment check: ${messageOf(error)}`);
    }
    await this.prisma.$transaction(async (tx) => {
      const { customerId } = await tx.customerOrder.findUniqueOrThrow({ where: { id: orderId } });
      await lockCustomer(tx, customerId);
      const order = await tx.customerOrder.findUniqueOrThrow({ where: { id: orderId } });
      const now = this.clock.now();
      if (order.status === 'AWAITING_PAYMENT' && order.payBy <= now) {
        await expireOrder(tx, order, now);
      }
    });
  }

  async dueRefunds(): Promise<string[]> {
    const rows = await this.prisma.refund.findMany({
      where: { nextTryAt: { lte: this.clock.now() }, status: { not: 'COMPLETED' } },
      orderBy: { nextTryAt: 'asc' },
      take: 50,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async processRefund(id: string): Promise<void> {
    const refund = await this.prisma.refund.findUniqueOrThrow({
      where: { id },
      include: { payment: true },
    });
    if (refund.status === 'COMPLETED') return;
    const now = this.clock.now();
    const nextTryAt = later(now, backoff(now.getTime() - refund.createdAt.getTime()));

    let result: GatewayRefund;
    try {
      result = refund.gatewayRefundId
        ? await this.gateway.getRefund(refund.gatewayRefundId)
        : await this.gateway.refund({
            paymentId: refund.payment.gatewayPaymentId!,
            amountPaise: refund.amountPaise,
            // The same key is used until the provider clearly says no, so a timeout is safe to retry.
            key: `${refund.id}-${refund.attempt}`,
          });
    } catch (error) {
      this.logger.error(`Refund ${id} did not go through: ${messageOf(error)}`);
      const isRefused = error instanceof GatewayRefusal && !refund.gatewayRefundId;
      if (isRefused && (await this.isAlreadyReturned(refund.payment))) {
        return this.finishRefund(id, null);
      }
      await this.prisma.refund.updateMany({
        where: { id, status: { not: 'COMPLETED' }, attempt: refund.attempt },
        data: {
          status: 'FAILED',
          lastError: messageOf(error).slice(0, 300),
          nextTryAt,
          ...(isRefused && { attempt: refund.attempt + 1 }),
        },
      });
      return;
    }

    if (result.status === 'processed') return this.finishRefund(id, result.id);
    const isFailed = result.status === 'failed';
    await this.prisma.refund.updateMany({
      where: { id, status: { not: 'COMPLETED' }, attempt: refund.attempt },
      data: isFailed
        ? {
            status: 'FAILED',
            lastError: 'The provider could not complete the refund',
            gatewayRefundId: null,
            attempt: refund.attempt + 1,
            nextTryAt,
          }
        : { status: 'PENDING', lastError: null, gatewayRefundId: result.id, nextTryAt },
    });
  }

  /** True when all the money went back, for example from the provider's own dashboard. */
  private async isAlreadyReturned(payment: Payment): Promise<boolean> {
    const attempts = await this.gateway.listPayments(payment.gatewayOrderId!).catch(() => []);
    return attempts.some((a) => a.id === payment.gatewayPaymentId && a.status === 'refunded');
  }

  private async finishRefund(id: string, gatewayRefundId: string | null): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const refund = await tx.refund.findUniqueOrThrow({
        where: { id },
        include: { payment: { include: { order: true } } },
      });
      const { order } = refund.payment;
      const now = this.clock.now();
      await lockCustomer(tx, await customerOf(tx, refund.paymentId));
      const { count } = await tx.refund.updateMany({
        where: { id, status: { not: 'COMPLETED' } },
        data: {
          status: 'COMPLETED',
          gatewayRefundId,
          lastError: null,
          nextTryAt: null,
          completedAt: now,
        },
      });
      if (count === 0) return;
      if (order) await completeRefund(tx, order, refund, now);
      if (refund.balanceReturnId) await finishReturn(tx, refund.balanceReturnId, now);
    });
    this.jobs.wake();
  }
}

async function customerOf(tx: Transaction, paymentId: string): Promise<string> {
  const select = { select: { customerId: true } } satisfies Prisma.TopUpDefaultArgs;
  const { order, topUp } = await tx.payment.findUniqueOrThrow({
    where: { id: paymentId },
    select: { order: select, topUp: select },
  });
  // The database makes sure that every payment has exactly one of them.
  return (order ?? topUp)!.customerId;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
