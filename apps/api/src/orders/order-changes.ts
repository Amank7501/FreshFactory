import {
  formatDate,
  formatPaise,
  previousStep,
  type OrderEventType,
  type PreparationStep,
} from '@freshfactory/contracts';
import { fromDateColumn } from '../common/dates.js';
import type { Transaction } from '../audit/audit.service.js';
import type { CustomerOrder, Payment, Refund } from '../generated/prisma/client.js';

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

/** Tells the customer in the app and by email. */
export async function notify(
  tx: Transaction,
  order: Pick<CustomerOrder, 'id' | 'customerId'>,
  now: Date,
  title: string,
  text: string,
  ticketId?: string,
  byEmail = true,
): Promise<void> {
  const { id: orderId, customerId } = order;
  const nextEmailAt = byEmail ? now : null;
  await tx.notification.create({
    data: { orderId, customerId, ticketId, title, text, createdAt: now, nextEmailAt },
  });
}

export type PaidOrder = CustomerOrder & { payment: Payment | null };

/** What can still be returned, from the payment or from what the balance was charged. */
export async function refundableAmount(
  tx: Transaction,
  { id: orderId, planDeliveryId, payment }: PaidOrder,
): Promise<number> {
  if (planDeliveryId) {
    const { _sum } = await tx.ledgerEntry.aggregate({
      where: { orderId, account: 'BALANCE' },
      _sum: { amountPaise: true },
    });
    return -(_sum.amountPaise ?? 0);
  }
  if (payment?.status !== 'PAID') return 0;
  const { _sum } = await tx.refund.aggregate({
    where: { paymentId: payment.id },
    _sum: { amountPaise: true },
  });
  return payment.amountPaise - (_sum.amountPaise ?? 0);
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
  order: PaidOrder,
  now: Date,
  info: EventInfo = {},
) {
  await tx.customerOrder.update({ where: { id: order.id }, data: { status: 'CANCELLED' } });
  await addEvent(tx, order.id, 'CANCELLED', now, info);
  // Part of the payment may already have been returned.
  const amountPaise = await refundableAmount(tx, order);
  if (amountPaise > 0) {
    await giveBack(tx, order, amountPaise, now, {
      staffId: info.staffId,
      reason: info.reason ?? 'Cancelled by the customer',
    });
  }
  await tx.refundRequest.updateMany({
    where: { orderId: order.id, status: 'PENDING' },
    data: { status: 'DECLINED', decidedAt: now, decisionReason: 'The whole order was cancelled' },
  });
  await notify(
    tx,
    order,
    now,
    `Order ${order.number} is cancelled`,
    cancelText(order, amountPaise),
  );
}

function cancelText(order: PaidOrder, refundPaise: number): string {
  if (order.planDeliveryId) {
    return refundPaise > 0
      ? `We returned ${formatPaise(refundPaise)} to your balance.`
      : 'Your money was already returned to your balance.';
  }
  if (refundPaise > 0) {
    return `Your refund of ${formatPaise(refundPaise)} has started. We will tell you when it is complete.`;
  }
  if (order.replacementForId) return 'This free replacement will not be delivered.';
  if (order.payment?.status === 'PAID') return 'Your payment was already returned.';
  return 'The order was not paid. If money left your account, it will be returned to you.';
}

/**
 * Returns part or all of an order's money. Money from the balance goes back there at once.
 * Otherwise a refund to the original payment method starts.
 */
export async function giveBack(
  tx: Transaction,
  order: PaidOrder,
  amountPaise: number,
  now: Date,
  info: { staffId?: string; reason: string },
): Promise<Refund | null> {
  const { id: orderId, customerId, payment } = order;
  if (!payment) {
    await tx.ledgerEntry.create({
      data: {
        customerId,
        orderId,
        account: 'BALANCE',
        type: 'DELIVERY_RETURN',
        amountPaise,
        createdAt: now,
      },
    });
    await addEvent(tx, orderId, 'RETURNED_TO_BALANCE', now, info);
    return null;
  }
  const refund = await startRefund(tx, payment, amountPaise, now, info.reason);
  await tx.ledgerEntry.create({
    data: { customerId, orderId, type: 'ORDER_REVERSAL', amountPaise, refundId: refund.id },
  });
  await addEvent(tx, orderId, 'REFUND_STARTED', now, info);
  return refund;
}

/** Moves a paid order one step through preparation. */
export async function moveOrder(
  tx: Transaction,
  order: CustomerOrder,
  to: PreparationStep,
  now: Date,
  info: { staffId: string; reason?: string },
) {
  await tx.customerOrder.update({ where: { id: order.id }, data: { status: to } });
  const isUndo = to === 'CONFIRMED' || to === previousStep(order.status);
  await addEvent(tx, order.id, isUndo ? 'STEP_UNDONE' : to, now, info);
  if (to === 'DELIVERED') {
    await notify(
      tx,
      order,
      now,
      `Order ${order.number} was delivered`,
      'If something is wrong, open the order and choose "Report a problem".',
      undefined,
      // A plan can deliver every day, which would mean an email every day.
      !order.planDeliveryId,
    );
  } else if (order.status === 'DELIVERED') {
    await notify(
      tx,
      order,
      now,
      `Order ${order.number} is not delivered yet`,
      'It was marked as delivered by mistake. We are sorry for the confusion.',
    );
  }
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
  await startRefund(tx, payment, payment.amountPaise, now, 'Payment arrived after the order ended');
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
  { id: refundId, amountPaise }: Refund,
  now: Date,
) {
  const { id: orderId, customerId } = order;
  await tx.ledgerEntry.create({
    data: { customerId, orderId, type: 'REFUND', amountPaise: -amountPaise, refundId },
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

/** The database refuses this if the refunds together would exceed the payment. */
function startRefund(
  tx: Transaction,
  payment: Payment,
  amountPaise: number,
  now: Date,
  reason: string,
): Promise<Refund> {
  return tx.refund.create({
    data: { paymentId: payment.id, amountPaise, reason, createdAt: now, nextTryAt: now },
  });
}
