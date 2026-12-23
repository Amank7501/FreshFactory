import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { AdminOrder, AdminOrderSummary } from '@freshfactory/contracts';
import { AuditService, type Transaction } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn } from '../common/dates.js';
import { PrismaService } from '../database/prisma.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import type { Actor } from '../staff/staff.service.js';
import { lockCustomer } from './capacity.js';
import { cancelOrder } from './order-changes.js';
import { adminOrderInclude, toAdminOrder } from './order-view.js';

const PAGE_SIZE = 50;

@Injectable()
export class AdminOrdersService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async list(query: {
    number?: string;
    cursor?: string;
  }): Promise<{ items: AdminOrderSummary[]; nextCursor: string | null }> {
    const rows = await this.prisma.customerOrder.findMany({
      where: query.number ? { number: { contains: query.number } } : {},
      orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
      take: PAGE_SIZE + 1,
      ...(query.cursor && { cursor: { id: query.cursor }, skip: 1 }),
      include: {
        customer: { select: { name: true } },
        slot: { include: { zone: { select: { name: true } } } },
      },
    });
    const page = rows.slice(0, PAGE_SIZE);
    return {
      items: page.map((row) => ({
        id: row.id,
        number: row.number,
        status: row.status,
        placedAt: row.placedAt.toISOString(),
        date: fromDateColumn(row.deliveryDate),
        slotName: row.slotName,
        totalPaise: row.totalPaise,
        customerName: row.customer.name,
        zoneName: row.slot.zone.name,
      })),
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
      if (order.status !== 'AWAITING_PAYMENT' && order.status !== 'CONFIRMED') {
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
}
