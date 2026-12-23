import {
  isCancellable,
  type AdminOrder,
  type AdminOrderSummary,
  type Order,
  type OrderAddress,
  type OrderEventType,
  type Refund,
} from '@freshfactory/contracts';
import { fromDateColumn } from '../common/dates.js';
import type { Prisma } from '../generated/prisma/client.js';

export const orderInclude = {
  items: { orderBy: [{ productName: 'asc' }, { size: 'asc' }] },
  events: { orderBy: { id: 'asc' }, include: { staff: { select: { name: true } } } },
  payment: { include: { refunds: { orderBy: { createdAt: 'asc' } } } },
  replacementFor: { select: { id: true, number: true } },
  replacements: { select: { id: true, number: true }, orderBy: { placedAt: 'asc' } },
  tickets: { select: { id: true, number: true, status: true }, orderBy: { createdAt: 'desc' } },
} satisfies Prisma.CustomerOrderInclude;

/** Leaves out the reason and provider details, which are for staff. */
export const toRefund = ({ id, amountPaise, status }: Refund): Refund => ({
  id,
  amountPaise,
  status,
});

export const adminOrderInclude = {
  ...orderInclude,
  refundRequests: { where: { status: 'PENDING' }, select: { id: true, amountPaise: true } },
  customer: { select: { id: true, name: true, email: true, phone: true } },
  slot: { include: { zone: { select: { name: true } } } },
} satisfies Prisma.CustomerOrderInclude;

export const summaryInclude = {
  customer: { select: { name: true } },
  slot: { include: { zone: { select: { name: true } } } },
} satisfies Prisma.CustomerOrderInclude;

export function toOrderSummary(
  row: Prisma.CustomerOrderGetPayload<{ include: typeof summaryInclude }>,
): AdminOrderSummary {
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    placedAt: row.placedAt.toISOString(),
    date: fromDateColumn(row.deliveryDate),
    slotName: row.slotName,
    totalPaise: row.totalPaise,
    customerName: row.customer.name,
    zoneName: row.slot.zone.name,
  };
}

type OrderRow = Prisma.CustomerOrderGetPayload<{ include: typeof orderInclude }>;
type AdminOrderRow = Prisma.CustomerOrderGetPayload<{ include: typeof adminOrderInclude }>;

function common(row: OrderRow, now: Date) {
  const isUnpaid = row.status === 'AWAITING_PAYMENT';
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    placedAt: row.placedAt.toISOString(),
    payBy: row.payBy.toISOString(),
    date: fromDateColumn(row.deliveryDate),
    slotName: row.slotName,
    startMinute: row.startMinute,
    endMinute: row.endMinute,
    cutoffAt: row.cutoffAt.toISOString(),
    address: row.address as unknown as OrderAddress,
    items: row.items.map((item) => ({
      packId: item.variantId,
      name: item.productName,
      size: item.size,
      unit: item.unit,
      quantity: item.quantity,
      pricePaise: item.pricePaise,
    })),
    subtotalPaise: row.subtotalPaise,
    deliveryFeePaise: row.deliveryFeePaise,
    totalPaise: row.totalPaise,
    paymentStatus: row.payment?.status ?? 'PENDING',
    replacementFor: row.replacementFor,
    replacements: row.replacements,
    tickets: row.tickets,
    canPay: isUnpaid && row.payBy > now,
    canCancel: (isUnpaid || row.status === 'CONFIRMED') && row.cutoffAt > now,
  } satisfies Partial<Order>;
}

export function toOrder(row: OrderRow, now: Date): Order {
  return {
    ...common(row, now),
    refunds: (row.payment?.refunds ?? []).map(toRefund),
    events: row.events.map((e) => ({ type: e.type as OrderEventType, at: e.at.toISOString() })),
  };
}

export function toAdminOrder(row: AdminOrderRow, now: Date): AdminOrder {
  const refunds = row.payment?.refunds ?? [];
  const paidPaise = row.payment?.status === 'PAID' ? row.payment.amountPaise : 0;
  return {
    ...common(row, now),
    // Staff may cancel after the cutoff too.
    canCancel: isCancellable(row.status),
    zoneName: row.slot.zone.name,
    customer: row.customer,
    paymentReference: row.payment?.gatewayPaymentId ?? null,
    paidAt: row.payment?.paidAt?.toISOString() ?? null,
    refunds: refunds.map((refund) => ({
      id: refund.id,
      amountPaise: refund.amountPaise,
      status: refund.status,
      reference: refund.gatewayRefundId,
      lastError: refund.lastError,
    })),
    refundablePaise: paidPaise - refunds.reduce((sum, refund) => sum + refund.amountPaise, 0),
    pendingRefundRequest: row.refundRequests[0] ?? null,
    events: row.events.map((e) => ({
      type: e.type as OrderEventType,
      at: e.at.toISOString(),
      staffName: e.staff?.name ?? null,
      reason: e.reason,
    })),
  };
}
