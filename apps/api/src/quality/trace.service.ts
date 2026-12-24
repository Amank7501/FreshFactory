import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { hasPermission, type StaffRole, type Trace } from '@freshfactory/contracts';
import { fromDateColumn } from '../common/dates.js';
import { PrismaService } from '../database/prisma.service.js';
import { findAffectedOrders, forRole } from './affected-orders.js';
import { summaryInclude, toBatchSummary } from './batches.service.js';

const id = { select: { id: true } };

/** Follows milk forward to orders, and packs and orders back to milk. */
@Injectable()
export class TraceService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async find(number: string, role: StaffRole): Promise<Trace> {
    const same = { equals: number, mode: 'insensitive' as const };
    const [collection, batches, packs, order, lots] = await Promise.all([
      this.prisma.milkCollection.findFirst({
        where: { number: same },
        include: { batches: true },
      }),
      this.prisma.processingBatch.findMany({
        where: {
          OR: [
            { number: same },
            { reference: same },
            { materials: { some: { lot: { OR: [{ number: same }, { supplierLot: same }] } } } },
          ],
        },
        include: { packs: id },
      }),
      this.prisma.packBatch.findMany({ where: { OR: [{ number: same }, { code: same }] } }),
      this.prisma.customerOrder.findFirst({
        where: { number: same },
        include: { items: { include: { packs: { include: { packBatch: true } } } } },
      }),
      this.prisma.materialLot.count({ where: { OR: [{ number: same }, { supplierLot: same }] } }),
    ]);
    if (!collection && !order && batches.length + packs.length + lots === 0) {
      throw new NotFoundException('Nothing has this number.');
    }

    const inOrder = order?.items.flatMap((item) => item.packs) ?? [];
    const batchIds = new Set([
      ...(collection?.batches.map((link) => link.batchId) ?? []),
      ...batches.map((batch) => batch.id),
      ...packs.map((pack) => pack.batchId),
      ...inOrder.map((link) => link.packBatch.batchId),
    ]);
    const rows = await this.prisma.processingBatch.findMany({
      where: { id: { in: [...batchIds] } },
      include: { ...summaryInclude, milk: true },
      orderBy: [{ date: 'desc' }, { number: 'asc' }],
    });
    // Milk leads to every pack of its batches. A pack or an order leads only to itself.
    const fromMilk = new Set(collection?.batches.map((link) => link.batchId));
    const packIds = [
      ...rows.filter((row) => fromMilk.has(row.id)).flatMap((row) => row.packs.map((p) => p.id)),
      ...batches.flatMap((batch) => batch.packs.map((pack) => pack.id)),
      ...packs.map((pack) => pack.id),
    ];
    const milkIds = collection
      ? [collection.id]
      : rows.flatMap((row) => row.milk.map((link) => link.collectionId));
    const allPacks = [...packIds, ...inOrder.map((link) => link.packBatchId)];

    const [milk, affected, recalls] = await Promise.all([
      this.prisma.milkCollection.findMany({
        where: { id: { in: milkIds } },
        include: { farmer: { select: { name: true } } },
        orderBy: [{ date: 'desc' }, { number: 'asc' }],
      }),
      order
        ? this.ofOrder(order.id, inOrder)
        : findAffectedOrders(this.prisma, [...new Set(packIds)]),
      this.prisma.recall.findMany({
        where: {
          OR: [
            { collectionId: { in: milkIds } },
            { batchId: { in: [...batchIds] } },
            { packs: { some: { packBatchId: { in: allPacks } } } },
          ],
        },
        select: { id: true, number: true },
        orderBy: { startedAt: 'desc' },
      }),
    ]);
    const canSeeCustomers = hasPermission(role, 'customer.view');
    return {
      milk: milk.map((row) => ({
        id: row.id,
        number: row.number,
        farmerName: row.farmer.name,
        date: fromDateColumn(row.date),
        status: row.status,
      })),
      batches: rows.map(toBatchSummary),
      orders: forRole(affected.orders, canSeeCustomers),
      possibleOrders: forRole(affected.possibleOrders, canSeeCustomers),
      recalls,
    };
  }

  private async ofOrder(orderId: string, links: { quantity: number }[]) {
    const row = await this.prisma.customerOrder.findUniqueOrThrow({
      where: { id: orderId },
      include: { customer: { select: { id: true, name: true, phone: true, email: true } } },
    });
    const { number, status, deliveryDate, customer } = row;
    const packs = links.reduce((sum, link) => sum + link.quantity, 0);
    return {
      orders: [
        { id: orderId, number, status, date: fromDateColumn(deliveryDate), packs, customer },
      ],
      possibleOrders: [],
    };
  }
}
