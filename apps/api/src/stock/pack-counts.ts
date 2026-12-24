import type { PackCounts } from '@freshfactory/contracts';
import { fromDateColumn } from '../common/dates.js';
import type { Prisma } from '../generated/prisma/client.js';

export const sumOf = (rows: { quantity: number }[]) =>
  rows.reduce((sum, { quantity }) => sum + quantity, 0);

export const removedSelect = { select: { quantity: true } };
/** Everything that decides how many packs are left. */
export const packCountInclude = {
  changes: removedSelect,
  items: {
    where: { orderItem: { order: { status: { not: 'CANCELLED' } } } },
    select: {
      quantity: true,
      orderItem: { select: { order: { select: { status: true } } } },
    },
  },
} satisfies Prisma.PackBatchInclude;
type Row = Prisma.PackBatchGetPayload<{ include: typeof packCountInclude }>;

export function toPackCounts({ packs, status, useBy, changes, items }: Row): PackCounts {
  const isDelivered = (item: Row['items'][number]) => item.orderItem.order.status === 'DELIVERED';
  return {
    packs,
    status,
    useBy: useBy && fromDateColumn(useBy),
    removed: sumOf(changes),
    delivered: sumOf(items.filter(isDelivered)),
    promised: sumOf(items.filter((item) => !isDelivered(item))),
  };
}
