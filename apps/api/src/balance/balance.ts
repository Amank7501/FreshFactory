import { formatPaise } from '@freshfactory/contracts';
import type { Transaction } from '../audit/audit.service.js';
import type { Payment, TopUp } from '../generated/prisma/client.js';

// The balance is always added up from the ledger. The database refuses an entry that would take it
// below zero, charge a delivery twice, or return more than a delivery cost.

export async function balanceOf(tx: Transaction, customerId: string): Promise<number> {
  const { _sum } = await tx.ledgerEntry.aggregate({
    where: { customerId, account: 'BALANCE' },
    _sum: { amountPaise: true },
  });
  return _sum.amountPaise ?? 0;
}

/** Tells the customer about their balance or a plan, in the app and by email. */
export async function tellCustomer(
  tx: Transaction,
  customerId: string,
  now: Date,
  title: string,
  text: string,
  subscriptionId?: string,
): Promise<void> {
  await tx.notification.create({
    data: { customerId, subscriptionId, title, text, createdAt: now, nextEmailAt: now },
  });
}

/** Money that really arrived always counts, even if it came late. */
export async function addMoney(tx: Transaction, topUp: TopUp, now: Date): Promise<void> {
  const { id: topUpId, customerId, amountPaise } = topUp;
  await tx.ledgerEntry.create({
    data: {
      customerId,
      topUpId,
      account: 'BALANCE',
      type: 'TOP_UP',
      amountPaise,
      createdAt: now,
    },
  });
  await tx.customer.update({ where: { id: customerId }, data: { lowBalanceToldAt: null } });
  await tellCustomer(
    tx,
    customerId,
    now,
    `${formatPaise(amountPaise)} added to your balance`,
    `Your balance is now ${formatPaise(await balanceOf(tx, customerId))}.`,
  );
}

const DAY_MS = 24 * 60 * 60_000;
/** The provider refuses refunds after six months. A few days are kept in hand. */
const REFUNDABLE_DAYS = 175;
/** Also the provider's smallest refund. */
const SMALLEST_REFUND_PAISE = 100;

/**
 * Splits an amount over earlier payments, newest first, because the oldest money is spent first.
 * What does not fit has to be paid by bank transfer.
 */
export function splitReturn(
  amountPaise: number,
  payments: { id: string; leftPaise: number }[],
): { refunds: { paymentId: string; amountPaise: number }[]; transferPaise: number } {
  const refunds: { paymentId: string; amountPaise: number }[] = [];
  let rest = amountPaise;
  payments.forEach(({ id, leftPaise }, index) => {
    let part = Math.min(rest, leftPaise);
    const after = rest - part;
    // Leaves enough for the next payment to be allowed to return it.
    if (after > 0 && after < SMALLEST_REFUND_PAISE && index < payments.length - 1) {
      part -= SMALLEST_REFUND_PAISE - after;
    }
    if (part < SMALLEST_REFUND_PAISE) return;
    refunds.push({ paymentId: id, amountPaise: part });
    rest -= part;
  });
  return { refunds, transferPaise: rest };
}

export async function planReturn(
  tx: Transaction,
  customerId: string,
  amountPaise: number,
  now: Date,
) {
  const payments = await tx.payment.findMany({
    where: {
      topUp: { customerId },
      status: 'PAID',
      paidAt: { gt: new Date(now.getTime() - REFUNDABLE_DAYS * DAY_MS) },
    },
    orderBy: { paidAt: 'desc' },
    include: { refunds: { select: { amountPaise: true } } },
  });
  const leftOf = (payment: Payment & { refunds: { amountPaise: number }[] }) =>
    payment.amountPaise - payment.refunds.reduce((sum, refund) => sum + refund.amountPaise, 0);
  return splitReturn(
    amountPaise,
    payments.map((payment) => ({ id: payment.id, leftPaise: leftOf(payment) })),
  );
}

/** Called when a refund of unused balance reaches the customer. */
export async function finishReturn(tx: Transaction, returnId: string, now: Date): Promise<void> {
  const { customerId, amountPaise, refunds } = await tx.balanceReturn.findUniqueOrThrow({
    where: { id: returnId },
    include: { refunds: { select: { status: true } } },
  });
  if (refunds.some((refund) => refund.status !== 'COMPLETED')) return;
  await tellCustomer(
    tx,
    customerId,
    now,
    `We returned ${formatPaise(amountPaise)} from your balance`,
    'Your bank may take a few days to show it.',
  );
}
