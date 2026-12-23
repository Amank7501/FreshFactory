import { formatDate, formatPaise, type OrderEventType } from '@freshfactory/contracts';
import { fromDateColumn } from '../common/dates.js';
import type { Transaction } from '../audit/audit.service.js';
import type { CustomerOrder, Payment } from '../generated/prisma/client.js';

// Steps shared by customers, staff, payments and background work.
// Each runs inside a transaction that already holds the customer's lock.

interface EventInfo {
  staffId?: string;
  reason?: string;
}

export async function addEvent(
  tx: Transaction,
  orderId: string,
  type: OrderEventType,
  at: Date,
  info: EventInfo = {},
): Promise<void> {
  await tx.orderEvent.create({ data: { orderId, type, at, ...info } });
}

async function notify(
  tx: Transaction,
  order: CustomerOrder,
  now: Date,
  title: string,
  text: string,
): Promise<void> {
  const { id: orderId, customerId } = order;
  await tx.notification.create({
    data: { orderId, customerId, title, text, createdAt: now, nextEmailAt: now },
  });
}

export async function confirmOrder(tx: Transaction, order: CustomerOrder, now: Date) {
  const { id: orderId, customerId, totalPaise } = order;
  await tx.customerOrder.update({ where: { id: orderId }, data: { status: 'CONFIRMED' } });
  await tx.ledgerEntry.create({
    data: { customerId, orderId, type: 'ORDER', amountPaise: -totalPaise },
  });
  await addEvent(tx, orderId, 'CONFIRMED', now);
  const day = formatDate(fromDateColumn(order.deliveryDate));
  await notify(
    tx,
    order,
    now,
    `Order ${order.number} is confirmed`,
    `We received ${formatPaise(totalPaise)}. Your delivery is on ${day}, ${order.slotName}.`,
  );
}

/** Used when the time to pay runs out. */
export async function expireOrder(tx: Transaction, order: CustomerOrder, now: Date) {
  await tx.customerOrder.update({ where: { id: order.id }, data: { status: 'EXPIRED' } });
  await addEvent(tx, order.id, 'EXPIRED', now);
  await notify(
    tx,
    order,
    now,
    `Order ${order.number} expired`,
    'We did not receive a payment in time, so the order was not placed. If money left your account, it will be returned to you.',
  );
}

/** The customer started another order, so this unpaid one gives up its place without a message. */
export async function replaceOrder(tx: Transaction, order: CustomerOrder, now: Date) {
  await tx.customerOrder.update({ where: { id: order.id }, data: { status: 'EXPIRED' } });
  await addEvent(tx, order.id, 'REPLACED', now);
}

export async function cancelOrder(
  tx: Transaction,
  order: CustomerOrder & { payment: Payment | null },
  now: Date,
  info: EventInfo = {},
) {
  await tx.customerOrder.update({ where: { id: order.id }, data: { status: 'CANCELLED' } });
  await addEvent(tx, order.id, 'CANCELLED', now, info);
  const isPaid = order.payment?.status === 'PAID';
  if (order.payment && isPaid) {
    const { id: orderId, customerId, totalPaise } = order;
    await tx.ledgerEntry.create({
      data: { customerId, orderId, type: 'ORDER_REVERSAL', amountPaise: totalPaise },
    });
    await startRefund(tx, order.payment, now, info.reason ?? 'Cancelled by the customer');
  }
  await notify(
    tx,
    order,
    now,
    `Order ${order.number} is cancelled`,
    isPaid
      ? `Your refund of ${formatPaise(order.totalPaise)} has started. We will tell you when it is complete.`
      : 'The order was not paid. If money left your account, it will be returned to you.',
  );
}

/** A payment arrived for an order that can no longer be delivered. */
export async function returnLatePayment(
  tx: Transaction,
  order: CustomerOrder,
  payment: Payment,
  now: Date,
) {
  if (order.status === 'AWAITING_PAYMENT') {
    await tx.customerOrder.update({ where: { id: order.id }, data: { status: 'EXPIRED' } });
  }
  await addEvent(tx, order.id, 'LATE_PAYMENT', now);
  await startRefund(tx, payment, now, 'Payment arrived after the order ended');
  await notify(
    tx,
    order,
    now,
    `Your payment for order ${order.number} is being returned`,
    `Your payment of ${formatPaise(order.totalPaise)} arrived after the order had ended, so the order was not placed. The refund has started.`,
  );
}

export async function completeRefund(
  tx: Transaction,
  order: CustomerOrder,
  amountPaise: number,
  now: Date,
) {
  const { id: orderId, customerId } = order;
  await tx.ledgerEntry.create({
    data: { customerId, orderId, type: 'REFUND', amountPaise: -amountPaise },
  });
  await addEvent(tx, orderId, 'REFUND_COMPLETED', now);
  await notify(
    tx,
    order,
    now,
    `Refund for order ${order.number}`,
    `We returned ${formatPaise(amountPaise)}. Your bank may take a few days to show it.`,
  );
}

async function startRefund(tx: Transaction, payment: Payment, now: Date, reason: string) {
  await tx.refund.create({
    data: {
      paymentId: payment.id,
      amountPaise: payment.amountPaise,
      reason,
      createdAt: now,
      nextTryAt: now,
    },
  });
}
