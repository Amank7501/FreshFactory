import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  isCancellable,
  nextStep,
  orderStatusLabels,
  stepProblem,
  type AdminOrder,
  type AdminOrderSummary,
  type ChangeStep,
  type ChangeStepResult,
  type OrderFilter,
  type Preparation,
  type PreparationStep,
} from '@freshfactory/contracts';
import { AuditService, type Transaction } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { customerMatches } from '../customers/customer-search.js';
import { PrismaService } from '../database/prisma.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import type { Actor } from '../staff/staff.service.js';
import { lockCustomer } from './capacity.js';
import { cancelOrder, moveOrder } from './order-changes.js';
import { adminOrderInclude, summaryInclude, toAdminOrder, toOrderSummary } from './order-view.js';

const PAGE_SIZE = 50;

@Injectable()
export class AdminOrdersService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async list(
    filter: OrderFilter,
  ): Promise<{ items: AdminOrderSummary[]; nextCursor: string | null }> {
    const { search, date, zoneId, slotId, status, cursor } = filter;
    const rows = await this.prisma.customerOrder.findMany({
      where: {
        status,
        slotId,
        deliveryDate: date && toDateColumn(date),
        slot: zoneId ? { zoneId } : undefined,
        OR: search
          ? [{ number: { contains: search.toUpperCase() } }, { customer: customerMatches(search) }]
          : undefined,
      },
      orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
      take: PAGE_SIZE + 1,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      include: summaryInclude,
    });
    const page = rows.slice(0, PAGE_SIZE);
    return {
      items: page.map(toOrderSummary),
      nextCursor: rows.length > PAGE_SIZE ? page.at(-1)!.id : null,
    };
  }

  async get(id: string, tx: Transaction = this.prisma): Promise<AdminOrder> {
    const row = await tx.customerOrder.findUnique({ where: { id }, include: adminOrderInclude });
    if (!row) throw new NotFoundException('Order not found.');
    return toAdminOrder(row, this.clock.now());
  }

  /** Staff may cancel after the cutoff. A paid order is always refunded in full. */
  async cancel(actor: Actor & { id: string }, id: string, reason: string): Promise<AdminOrder> {
    const found = await this.prisma.customerOrder.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('Order not found.');
    const result = await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, found.customerId);
      const order = await tx.customerOrder.findUniqueOrThrow({
        where: { id },
        include: { payment: true },
      });
      if (!isCancellable(order.status)) {
        throw new ConflictException('This order has already ended.');
      }
      await cancelOrder(tx, order, this.clock.now(), { staffId: actor.id, reason });
      await this.audit.record(tx, {
        actorId: actor.id,
        requestId: actor.requestId,
        action: 'order.cancelled',
        entityType: 'customer_order',
        entityId: id,
        entityLabel: order.number,
        reason,
        before: { orderStatus: order.status },
        after: { orderStatus: 'CANCELLED' },
      });
      return this.get(id, tx);
    });
    this.jobs.wake();
    return result;
  }

  /** Each order is saved on its own, so one that cannot move does not stop the others. */
  async changeStep(actor: Actor & { id: string }, change: ChangeStep): Promise<ChangeStepResult> {
    const result: ChangeStepResult = { changed: 0, problems: [], warnings: [] };
    const found = await this.prisma.customerOrder.findMany({
      where: { id: { in: change.orderIds } },
      select: { id: true, number: true, customerId: true },
      orderBy: { number: 'asc' },
    });
    for (const order of found) {
      const { number } = order;
      const { problem, warning } = await this.moveOne(actor, order, change);
      if (problem) result.problems.push({ number, message: problem });
      else result.changed += 1;
      if (warning) result.warnings.push({ number, message: warning });
    }
    if (result.changed > 0) this.jobs.wake();
    return result;
  }

  /** Returns the problem when the order was left alone. A warning is for an order that moved. */
  private moveOne(
    actor: Actor & { id: string },
    { id, number, customerId }: { id: string; number: string; customerId: string },
    { from, to, reason }: ChangeStep,
  ): Promise<{ problem?: string; warning?: string }> {
    return this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, customerId);
      const order = await tx.customerOrder.findUniqueOrThrow({ where: { id } });
      if (order.status !== from) {
        return { problem: `It is now ${orderStatusLabels[order.status].toLowerCase()}.` };
      }
      const now = this.clock.now();
      const isForward = to === nextStep(from);
      const problem =
        isForward && stepProblem({ ...order, date: fromDateColumn(order.deliveryDate) }, now);
      if (problem) return { problem };
      const packs = isForward ? await this.checkPacks(tx, id, to) : {};
      if (packs.problem) return packs;

      const info = { staffId: actor.id, reason: isForward ? undefined : reason };
      await moveOrder(tx, order, to, now, info);
      await this.audit.record(tx, {
        actorId: actor.id,
        requestId: actor.requestId,
        action: 'order.status_changed',
        entityType: 'customer_order',
        entityId: id,
        entityLabel: number,
        reason: info.reason,
        before: { orderStatus: from },
        after: { orderStatus: to },
      });
      return packs;
    });
  }

  /** An order is packed only from released packs. A delivery is recorded as it is. */
  private async checkPacks(
    tx: Transaction,
    orderId: string,
    to: PreparationStep,
  ): Promise<{ problem?: string; warning?: string }> {
    if (to !== 'PACKED' && to !== 'DELIVERED') return {};
    const items = await tx.orderItem.findMany({
      where: { orderId },
      include: { packs: { include: { packBatch: true } } },
    });
    const links = items.flatMap((item) => item.packs);
    if (links.some(({ packBatch }) => packBatch.status !== 'RELEASED')) {
      return to === 'PACKED'
        ? { problem: 'It contains packs that are not released. Replace them first.' }
        : { warning: 'It contains packs that are not released. Check it straight away.' };
    }
    if (to === 'DELIVERED') return {};
    const sum = (list: { quantity: number }[]) => list.reduce((n, { quantity }) => n + quantity, 0);
    const missing = sum(items) - sum(links);
    return missing > 0
      ? { problem: `${missing} of its packs have no batch. Fill the orders from stock first.` }
      : {};
  }

  /** What has to be packed for a date, added up per slot. Packed orders stay in the total. */
  async preparation(date: string): Promise<Preparation> {
    const now = this.clock.now();
    const rows = await this.prisma.customerOrder.findMany({
      where: {
        deliveryDate: toDateColumn(date),
        status: { in: ['CONFIRMED', 'PREPARING', 'PACKED', 'DELIVERED'] },
      },
      select: {
        status: true,
        slotId: true,
        slotName: true,
        startMinute: true,
        endMinute: true,
        cutoffAt: true,
        slot: { select: { zone: { select: { name: true } } } },
        items: true,
      },
      orderBy: [{ startMinute: 'asc' }, { slotId: 'asc' }],
    });
    const slots = new Map<string, Preparation['slots'][number]>();
    for (const row of rows) {
      const slot = slots.get(row.slotId) ?? {
        slotId: row.slotId,
        zoneName: row.slot.zone.name,
        slotName: row.slotName,
        startMinute: row.startMinute,
        endMinute: row.endMinute,
        isFinal: true,
        orders: 0,
        items: [],
      };
      slots.set(row.slotId, slot);
      slot.orders += 1;
      slot.isFinal &&= row.cutoffAt <= now;
      const isLeft = row.status === 'CONFIRMED' || row.status === 'PREPARING';
      for (const item of row.items) {
        let line = slot.items.find((i) => i.packId === item.variantId);
        if (!line) {
          const { variantId, productName, size, unit } = item;
          line = { packId: variantId, name: productName, size, unit, total: 0, left: 0 };
          slot.items.push(line);
        }
        line.total += item.quantity;
        if (isLeft) line.left += item.quantity;
      }
    }
    for (const slot of slots.values()) {
      slot.items.sort((a, b) => a.name.localeCompare(b.name) || a.size - b.size);
    }
    return { date, slots: [...slots.values()] };
  }
}
