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
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { PrismaService } from '../database/prisma.service.js';
import type { CustomerOrder, Payment } from '../generated/prisma/client.js';
import { JobsService } from '../jobs/jobs.service.js';
import {
  bookedPlaces,
  dayKey,
  lockCustomer,
  lockProducts,
  lockZone,
  orderedAmounts,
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
  async start(customerId: string, orderId: string): Promise<PaymentStart> {
    const { order, payment } = await this.find(customerId, orderId);
    const now = this.clock.now();
    if (order.status !== 'AWAITING_PAYMENT' || order.payBy <= now) {
      throw new ConflictException('This order can no longer be paid.');
    }

    let { gatewayOrderId } = payment;
    if (!gatewayOrderId) {
      const created = await this.createGatewayOrder(payment.amountPaise, order.number);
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
      secondsLeft: Math.floor((order.payBy.getTime() - now.getTime()) / 1000),
    };
  }

  /** The browser's word is never enough. It only makes the server ask the provider now. */
  async verify(customerId: string, orderId: string, { result }: VerifyPayment): Promise<void> {
    const { payment } = await this.find(customerId, orderId);
    if (!payment.gatewayOrderId) return;
    if (
      result &&
      !this.gateway.isGenuineResult(payment.gatewayOrderId, result.paymentId, result.signature)
    ) {
      throw new BadRequestException('This payment result is not valid.');
    }
    await this.settle(payment.id);
  }

  async payInTestMode(customerId: string, orderId: string, outcome: TestPayment['outcome']) {
    const { payment } = await this.find(customerId, orderId);
    if (this.gateway.provider !== 'test' || !payment.gatewayOrderId) {
      throw new NotFoundException('Not found.');
    }
    (this.gateway as TestGateway).pay(payment.gatewayOrderId, outcome);
    await this.settle(payment.id);
  }

  private async find(customerId: string, orderId: string) {
    const order = await this.prisma.customerOrder.findFirst({
      where: { id: orderId, customerId },
      include: { payment: true },
    });
    if (!order?.payment) throw new NotFoundException('Order not found.');
    return { order, payment: order.payment };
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
      const found = await tx.payment.findUniqueOrThrow({ where: { id }, include: { order: true } });
      await lockCustomer(tx, found.order.customerId);
      const current = await tx.payment.findUniqueOrThrow({
        where: { id },
        include: { order: true },
      });
      if (current.status === 'PAID') return;

      const now = this.clock.now();
      const { order } = current;
      const payment = await tx.payment.update({
        where: { id },
        data: { status: 'PAID', gatewayPaymentId: received.id, paidAt: now, nextCheckAt: null },
      });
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

    const products = await tx.product.findMany({
      where: { id: { in: productIds } },
      include: { dateLimits: onDate },
    });
    const ordered = await orderedAmounts(tx, productIds, [date], now, order.id);
    return products.every((product) => {
      const limit = product.dateLimits[0]?.limit ?? product.dailyLimit;
      if (limit === null) return true;
      const wanted = items
        .filter((i) => i.productId === product.id)
        .reduce((sum, i) => sum + i.size * i.quantity, 0);
      return wanted + (ordered.get(dayKey(product.id, date)) ?? 0) <= limit;
    });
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
      const refund = gatewayPaymentId
        ? await this.prisma.refund.findFirst({ where: { payment: { gatewayPaymentId } } })
        : null;
      if (refund) await this.processRefund(refund.id);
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

  /** True when the money went back another way, such as from the provider's own dashboard. */
  private async isAlreadyReturned(payment: Payment): Promise<boolean> {
    const attempts = await this.gateway.listPayments(payment.gatewayOrderId!).catch(() => []);
    return attempts.some((a) => a.id === payment.gatewayPaymentId && a.status === 'refunded');
  }

  private async finishRefund(id: string, gatewayRefundId: string | null): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { payment } = await tx.refund.findUniqueOrThrow({
        where: { id },
        include: { payment: { include: { order: true } } },
      });
      await lockCustomer(tx, payment.order.customerId);
      const { count } = await tx.refund.updateMany({
        where: { id, status: { not: 'COMPLETED' } },
        data: { status: 'COMPLETED', gatewayRefundId, lastError: null, nextTryAt: null },
      });
      if (count > 0) {
        await completeRefund(tx, payment.order, payment.amountPaise, this.clock.now());
      }
    });
    this.jobs.wake();
  }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
