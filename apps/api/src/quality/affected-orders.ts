import type { TraceOrder } from '@freshfactory/contracts';
import type { Transaction } from '../audit/audit.service.js';
import { fromDateColumn } from '../common/dates.js';

export type AffectedOrder = TraceOrder & { customer: NonNullable<TraceOrder['customer']> };

/**
 * Finds the orders that contain packs, and the packed or delivered ones that may contain them because
 * nobody recorded a batch.
 */
export async function findAffectedOrders(
  tx: Transaction,
  packBatchIds: string[],
): Promise<{ orders: AffectedOrder[]; possibleOrders: AffectedOrder[] }> {
  if (packBatchIds.length === 0) return { orders: [], possibleOrders: [] };
  const linked = await tx.$queryRaw<{ id: string; packs: number }[]>`
    SELECT i.order_id AS id, sum(l.quantity)::int AS packs
    FROM order_item_pack l JOIN order_item i ON i.id = l.order_item_id
    WHERE l.pack_batch_id = ANY(${packBatchIds})
    GROUP BY i.order_id`;
  const possible = await tx.$queryRaw<{ id: string; packs: number }[]>`
    SELECT id, sum(missing)::int AS packs FROM (
      SELECT o.id, i.quantity - coalesce(
          (SELECT sum(l.quantity) FROM order_item_pack l WHERE l.order_item_id = i.id), 0
        ) AS missing
      FROM order_item i JOIN customer_order o ON o.id = i.order_id
      WHERE o.status IN ('PACKED', 'DELIVERED') AND EXISTS (
        SELECT 1 FROM pack_batch p
        WHERE p.id = ANY(${packBatchIds}) AND p.variant_id = i.variant_id
          AND o.delivery_date >= p.packed_on
          AND (p.use_by IS NULL OR o.delivery_date <= p.use_by)
      )
    ) items
    WHERE missing > 0
    GROUP BY id`;

  const certain = new Set(linked.map(({ id }) => id));
  return {
    orders: await load(tx, linked),
    possibleOrders: await load(
      tx,
      possible.filter(({ id }) => !certain.has(id)),
    ),
  };
}

async function load(
  tx: Transaction,
  found: { id: string; packs: number }[],
): Promise<AffectedOrder[]> {
  const rows = await tx.customerOrder.findMany({
    where: { id: { in: found.map(({ id }) => id) } },
    include: { customer: { select: { id: true, name: true, phone: true, email: true } } },
    orderBy: [{ deliveryDate: 'desc' }, { number: 'asc' }],
  });
  const packs = new Map(found.map((order) => [order.id, order.packs]));
  return rows.map(({ id, number, status, deliveryDate, customer }) => ({
    id,
    number,
    status,
    date: fromDateColumn(deliveryDate),
    packs: packs.get(id)!,
    customer,
  }));
}

/** Leaves customers out for roles that may not see them. */
export const forRole = (orders: AffectedOrder[], canSeeCustomers: boolean): TraceOrder[] =>
  canSeeCustomers ? orders : orders.map((order) => ({ ...order, customer: null }));
