import type { AdminOrder, Order, OrderAddress, OrderEventType } from '@freshfactory/contracts';
import { fromDateColumn } from '../common/dates.js';
import type { Prisma } from '../generated/prisma/client.js';

export const orderInclude = {
  items: { orderBy: [{ productName: 'asc' }, { size: 'asc' }] },
  events: { orderBy: { id: 'asc' }, include: { staff: { select: { name: true } } } },
  payment: { include: { refund: true } },
} satisfies Prisma.CustomerOrderInclude;

export const adminOrderInclude = {
  ...orderInclude,
  customer: { select: { name: true, email: true, phone: true } },
  slot: { include: { zone: { select: { name: true } } } },
} satisfies Prisma.CustomerOrderInclude;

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
    canPay: isUnpaid && row.payBy > now,
    canCancel: (isUnpaid || row.status === 'CONFIRMED') && row.cutoffAt > now,
  } satisfies Partial<Order>;
}

export function toOrder(row: OrderRow, now: Date): Order {
  const refund = row.payment?.refund;
  return {
    ...common(row, now),
    refund: refund ? { amountPaise: refund.amountPaise, status: refund.status } : null,
    events: row.events.map((e) => ({ type: e.type as OrderEventType, at: e.at.toISOString() })),
  };
}

export function toAdminOrder(row: AdminOrderRow, now: Date): AdminOrder {
  const refund = row.payment?.refund;
  return {
    ...common(row, now),
    // Staff may cancel after the cutoff too.
    canCancel: row.status === 'AWAITING_PAYMENT' || row.status === 'CONFIRMED',
    zoneName: row.slot.zone.name,
    customer: row.customer,
    paymentReference: row.payment?.gatewayPaymentId ?? null,
    paidAt: row.payment?.paidAt?.toISOString() ?? null,
    refund: refund
      ? {
          amountPaise: refund.amountPaise,
          status: refund.status,
          reference: refund.gatewayRefundId,
          lastError: refund.lastError,
        }
      : null,
    events: row.events.map((e) => ({
      type: e.type as OrderEventType,
      at: e.at.toISOString(),
      staffName: e.staff?.name ?? null,
      reason: e.reason,
    })),
  };
}
