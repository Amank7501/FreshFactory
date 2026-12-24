import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  BatchLinks,
  LinkedPack,
  LinkPacks,
  LinkResult,
  OrderPacks,
  UnlinkPacks,
} from '@freshfactory/contracts';
import { AuditService, type Transaction } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { PrismaService } from '../database/prisma.service.js';
import type { OrderStatus, PackBatch } from '../generated/prisma/client.js';
import { addBatchEvent, packEntry, type StaffActor } from './batch-records.js';

const PAID: OrderStatus[] = ['CONFIRMED', 'PREPARING', 'PACKED', 'DELIVERED'];

const toLinked = (pack: PackBatch, quantity: number): LinkedPack => ({
  id: pack.id,
  batchId: pack.batchId,
  number: pack.number,
  code: pack.code,
  status: pack.status,
  useBy: pack.useBy && fromDateColumn(pack.useBy),
  quantity,
});
const add = (list: { quantity: number }[]) => list.reduce((sum, { quantity }) => sum + quantity, 0);

/** Records which packs went into which orders, so a recall can find them. */
@Injectable()
export class PackLinksService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async ofDate(date: string): Promise<BatchLinks> {
    const deliveryDate = toDateColumn(date);
    const items = await this.prisma.orderItem.findMany({
      where: { order: { deliveryDate, status: { in: PAID } } },
      include: { order: { select: { slotId: true } }, packs: { include: { packBatch: true } } },
    });
    const released = await this.prisma.packBatch.findMany({
      where: {
        status: 'RELEASED',
        variantId: { in: [...new Set(items.map((item) => item.variantId))] },
        packedOn: { lte: deliveryDate },
        useBy: { gte: deliveryDate },
      },
      include: { items: { where: { orderItem: { order: { status: { not: 'CANCELLED' } } } } } },
      orderBy: [{ useBy: 'asc' }, { number: 'asc' }],
    });

    const slots = new Map<string, Map<string, BatchLinks['slots'][number]['items'][number]>>();
    for (const { order, variantId, quantity, packs } of items) {
      const slot = slots.get(order.slotId) ?? new Map();
      slots.set(order.slotId, slot);
      const line = slot.get(variantId) ?? {
        packId: variantId,
        total: 0,
        linked: [],
        choices: released
          .filter((pack) => pack.variantId === variantId)
          .map((pack) => toLinked(pack, pack.packs - add(pack.items)))
          .filter((pack) => pack.quantity > 0),
      };
      slot.set(variantId, line);
      line.total += quantity;
      for (const link of packs) {
        const same = line.linked.find((l: LinkedPack) => l.id === link.packBatchId);
        if (same) same.quantity += link.quantity;
        else line.linked.push(toLinked(link.packBatch, link.quantity));
      }
    }
    return {
      slots: [...slots].map(([slotId, lines]) => ({ slotId, items: [...lines.values()] })),
    };
  }

  async ofOrder(orderId: string): Promise<OrderPacks> {
    const items = await this.prisma.orderItem.findMany({
      where: { orderId },
      include: { packs: { include: { packBatch: true } } },
      orderBy: [{ productName: 'asc' }, { size: 'asc' }],
    });
    if (items.length === 0) throw new NotFoundException('Order not found.');
    return {
      items: items.flatMap(({ productName, size, unit, packs }) =>
        packs.map(({ packBatch, quantity }) => ({
          ...toLinked(packBatch, quantity),
          name: productName,
          size,
          unit,
        })),
      ),
      withoutBatch: add(items) - add(items.flatMap((item) => item.packs)),
    };
  }

  /** Fills the orders of one slot, oldest first, until they or the packs run out. */
  async link(actor: StaffActor, { date, slotId, packBatchId }: LinkPacks): Promise<LinkResult> {
    return this.prisma.$transaction(async (tx) => {
      // One person at a time per slot, without stopping customers who are ordering.
      await tx.$queryRaw`SELECT id FROM delivery_slot WHERE id = ${slotId} FOR NO KEY UPDATE`;
      const pack = await this.lockPack(tx, packBatchId);
      if (pack.status !== 'RELEASED') {
        throw new ConflictException('Only released packs can go into orders.');
      }
      if (fromDateColumn(pack.useBy!) < date) {
        throw new ConflictException('These packs do not last until the delivery date.');
      }
      if (fromDateColumn(pack.packedOn) > date) {
        throw new ConflictException('These packs were filled after the delivery date.');
      }
      const used = await tx.orderItemPack.aggregate({
        where: { packBatchId, orderItem: { order: { status: { not: 'CANCELLED' } } } },
        _sum: { quantity: true },
      });
      let left = pack.packs - (used._sum.quantity ?? 0);
      if (left <= 0)
        throw new ConflictException('Every pack of this batch is already in an order.');

      const items = await tx.orderItem.findMany({
        where: {
          variantId: pack.variantId,
          order: { slotId, deliveryDate: toDateColumn(date), status: { in: PAID } },
        },
        include: { packs: true, order: { select: { number: true } } },
        orderBy: [{ order: { placedAt: 'asc' } }, { id: 'asc' }],
      });
      let linked = 0;
      let stillMissing = 0;
      const orders: string[] = [];
      for (const { id: orderItemId, quantity, packs, order } of items) {
        const missing = quantity - add(packs);
        const amount = Math.min(missing, left);
        stillMissing += missing - amount;
        if (amount <= 0) continue;
        await tx.orderItemPack.upsert({
          where: { orderItemId_packBatchId: { orderItemId, packBatchId } },
          create: { orderItemId, packBatchId, quantity: amount },
          update: { quantity: { increment: amount } },
        });
        left -= amount;
        linked += amount;
        orders.push(order.number);
      }
      if (linked > 0) await this.record(tx, actor, pack, 'LINKED', orders, linked);
      return { linked, stillMissing };
    });
  }

  async unlink(actor: StaffActor, { packBatchId, from, reason }: UnlinkPacks): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const pack = await this.lockPack(tx, packBatchId);
      const rows = await tx.orderItemPack.findMany({
        where: {
          packBatchId,
          orderItem: {
            order:
              'orderId' in from
                ? { id: from.orderId }
                : { slotId: from.slotId, deliveryDate: toDateColumn(from.date) },
          },
        },
        include: { orderItem: { select: { order: { select: { number: true, status: true } } } } },
      });
      // After a recall, only an order that is still open can get other packs.
      const removable = rows.filter(
        ({ orderItem: { order } }) =>
          pack.status !== 'RECALLED' ||
          order.status === 'CONFIRMED' ||
          order.status === 'PREPARING',
      );
      if (removable.length === 0) {
        throw new ConflictException(
          rows.length === 0
            ? 'These packs are not in this order any more.'
            : 'Recalled packs stay linked to packed and delivered orders.',
        );
      }
      await tx.orderItemPack.deleteMany({
        where: { packBatchId, orderItemId: { in: removable.map((row) => row.orderItemId) } },
      });
      const orders = removable.map((row) => row.orderItem.order.number);
      await this.record(tx, actor, pack, 'UNLINKED', orders, add(removable), reason);
    });
  }

  private async lockPack(tx: Transaction, id: string): Promise<PackBatch> {
    await tx.$queryRaw`SELECT id FROM pack_batch WHERE id = ${id} FOR UPDATE`;
    const pack = await tx.packBatch.findUnique({ where: { id } });
    if (!pack) throw new NotFoundException('Packs not found.');
    return pack;
  }

  private async record(
    tx: Transaction,
    actor: StaffActor,
    pack: PackBatch,
    type: 'LINKED' | 'UNLINKED',
    orders: string[],
    packs: number,
    reason?: string,
  ): Promise<void> {
    const after = { orders, packs };
    await addBatchEvent(tx, actor, {
      batchId: pack.batchId,
      packBatchId: pack.id,
      type,
      at: this.clock.now(),
      reason,
      after,
    });
    await this.audit.record(tx, {
      ...packEntry(actor, pack, `packs.${type.toLowerCase()}`),
      reason,
      after,
    });
  }
}
