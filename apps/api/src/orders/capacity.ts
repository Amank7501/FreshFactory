import type { Transaction } from '../audit/audit.service.js';
import { toDateColumn } from '../common/dates.js';
import { Prisma } from '../generated/prisma/client.js';

/** Orders that hold a place: every live order, and unpaid ones until their time runs out. */
const holding = (now: Date, exceptId: string) => Prisma.sql`
  o.id <> ${exceptId}
  AND o.status NOT IN ('EXPIRED', 'CANCELLED')
  AND (o.status <> 'AWAITING_PAYMENT' OR o.pay_by > ${now})`;

/** Coming plan deliveries hold a place too. At the cutoff each one becomes an order. */
const planned = (exceptId: string) => Prisma.sql`
  d.id <> ${exceptId} AND d.status = 'PLANNED' AND d.problem IS NULL`;

export const dayKey = (id: string, date: string) => `${id}|${date}`;

/** Counts orders and plan deliveries per slot and date. Lock the area first when the answer decides a booking. */
export async function bookedPlaces(
  tx: Transaction,
  slotIds: string[],
  dates: string[],
  now: Date,
  exceptId = '',
): Promise<Map<string, number>> {
  const rows = await tx.$queryRaw<{ id: string; date: string; total: number }[]>`
    SELECT id, date::text AS date, count(*)::int AS total FROM (
      SELECT o.slot_id AS id, o.delivery_date AS date FROM customer_order o
      WHERE o.slot_id = ANY(${slotIds}) AND o.delivery_date = ANY(${dates}::date[])
        AND ${holding(now, exceptId)}
      UNION ALL
      SELECT d.slot_id, d.date FROM subscription_delivery d
      WHERE d.slot_id = ANY(${slotIds}) AND d.date = ANY(${dates}::date[])
        AND ${planned(exceptId)}
    ) places
    GROUP BY id, date`;
  return new Map(rows.map((row) => [dayKey(row.id, row.date), row.total]));
}

/** Adds up what is ordered per product and date, in the product's unit across all pack sizes. */
export async function orderedAmounts(
  tx: Transaction,
  productIds: string[],
  dates: string[],
  now: Date,
  exceptId = '',
): Promise<Map<string, number>> {
  const rows = await tx.$queryRaw<{ id: string; date: string; total: number }[]>`
    SELECT id, date::text AS date, sum(amount)::float8 AS total FROM (
      SELECT i.product_id AS id, o.delivery_date AS date, i.size::bigint * i.quantity AS amount
      FROM order_item i JOIN customer_order o ON o.id = i.order_id
      WHERE i.product_id = ANY(${productIds}) AND o.delivery_date = ANY(${dates}::date[])
        AND ${holding(now, exceptId)}
      UNION ALL
      SELECT v.product_id, d.date, v.size::bigint * d.quantity
      FROM subscription_delivery d
        JOIN subscription s ON s.id = d.subscription_id
        JOIN product_variant v ON v.id = s.variant_id
      WHERE v.product_id = ANY(${productIds}) AND d.date = ANY(${dates}::date[])
        AND ${planned(exceptId)}
    ) amounts
    GROUP BY id, date`;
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

/** Checks items against each product's limit for a date. Lock the products first. */
export async function withinDailyLimits(
  tx: Transaction,
  items: { productId: string; size: number; quantity: number }[],
  date: string,
  now: Date,
  exceptId = '',
): Promise<boolean> {
  const productIds = [...new Set(items.map((i) => i.productId))];
  const products = await tx.product.findMany({
    where: { id: { in: productIds } },
    include: { dateLimits: { where: { date: toDateColumn(date) } } },
  });
  const ordered = await orderedAmounts(tx, productIds, [date], now, exceptId);
  return products.every((product) => {
    const limit = product.dateLimits[0]?.limit ?? product.dailyLimit;
    if (limit === null) return true;
    const wanted = items
      .filter((i) => i.productId === product.id)
      .reduce((sum, i) => sum + i.size * i.quantity, 0);
    return wanted + (ordered.get(dayKey(product.id, date)) ?? 0) <= limit;
  });
}
