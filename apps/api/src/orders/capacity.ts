import type { Transaction } from '../audit/audit.service.js';
import { Prisma } from '../generated/prisma/client.js';

/** Orders that hold a place: every live order, and unpaid ones until their time runs out. */
const holding = (now: Date, exceptOrderId: string) => Prisma.sql`
  o.id <> ${exceptOrderId}
  AND o.status NOT IN ('EXPIRED', 'CANCELLED')
  AND (o.status <> 'AWAITING_PAYMENT' OR o.pay_by > ${now})`;

export const dayKey = (id: string, date: string) => `${id}|${date}`;

/** Counts orders per slot and date. Lock the area first when the answer decides a booking. */
export async function bookedPlaces(
  tx: Transaction,
  slotIds: string[],
  dates: string[],
  now: Date,
  exceptOrderId = '',
): Promise<Map<string, number>> {
  const rows = await tx.$queryRaw<{ id: string; date: string; total: number }[]>`
    SELECT o.slot_id AS id, o.delivery_date::text AS date, count(*)::int AS total
    FROM customer_order o
    WHERE o.slot_id = ANY(${slotIds}) AND o.delivery_date = ANY(${dates}::date[])
      AND ${holding(now, exceptOrderId)}
    GROUP BY o.slot_id, o.delivery_date`;
  return new Map(rows.map((row) => [dayKey(row.id, row.date), row.total]));
}

/** Adds up what is ordered per product and date, in the product's unit across all pack sizes. */
export async function orderedAmounts(
  tx: Transaction,
  productIds: string[],
  dates: string[],
  now: Date,
  exceptOrderId = '',
): Promise<Map<string, number>> {
  const rows = await tx.$queryRaw<{ id: string; date: string; total: number }[]>`
    SELECT i.product_id AS id, o.delivery_date::text AS date,
      sum(i.size::bigint * i.quantity)::float8 AS total
    FROM order_item i JOIN customer_order o ON o.id = i.order_id
    WHERE i.product_id = ANY(${productIds}) AND o.delivery_date = ANY(${dates}::date[])
      AND ${holding(now, exceptOrderId)}
    GROUP BY i.product_id, o.delivery_date`;
  return new Map(rows.map((row) => [dayKey(row.id, row.date), row.total]));
}

/** Locks rows in a fixed order, so two orders can never wait for each other. */
export async function lockProducts(tx: Transaction, ids: string[]): Promise<void> {
  await tx.$queryRaw`SELECT id FROM product WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`;
}
export async function lockZone(tx: Transaction, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM delivery_zone WHERE id = ${id} FOR UPDATE`;
}
export async function lockCustomer(tx: Transaction, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM customer WHERE id = ${id} FOR UPDATE`;
}
