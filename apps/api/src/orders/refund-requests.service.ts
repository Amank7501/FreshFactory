import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  formatPaise,
  type CreateRefundRequest,
  type RefundRequest,
  type RefundRequestStatus,
} from '@freshfactory/contracts';
import { AuditService, type Transaction } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { JobsService } from '../jobs/jobs.service.js';
import type { Actor } from '../staff/staff.service.js';
import { lockCustomer } from './capacity.js';
import { giveBack, notify, refundableAmount } from './order-changes.js';

const LIST_SIZE = 100;
const include = {
  order: { select: { id: true, number: true, customer: { select: { name: true } } } },
  ticket: { select: { id: true, number: true } },
  requestedBy: { select: { name: true } },
  decidedBy: { select: { name: true } },
} satisfies Prisma.RefundRequestInclude;

/** Asking for a refund and approving it are separate steps. Only approving sends money. */
@Injectable()
export class RefundRequestsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /** The oldest waiting requests first, or the newest decisions first. */
  async list(status: RefundRequestStatus): Promise<{ items: RefundRequest[]; nextCursor: null }> {
    const rows = await this.prisma.refundRequest.findMany({
      where: { status },
      orderBy: status === 'PENDING' ? { requestedAt: 'asc' } : { decidedAt: 'desc' },
      take: LIST_SIZE,
      include,
    });
    return { items: rows.map(toView), nextCursor: null };
  }

  async create(
    actor: Actor & { id: string },
    orderId: string,
    { amountPaise, reason, ticketId }: CreateRefundRequest,
  ): Promise<RefundRequest> {
    return this.withOrder(orderId, async (tx, order) => {
      if (ticketId) await checkTicket(tx, ticketId, orderId);
      if (await tx.refundRequest.findFirst({ where: { orderId, status: 'PENDING' } })) {
        throw new ConflictException('This order already has a refund waiting for a decision.');
      }
      await checkAmount(tx, order, amountPaise);
      const { id } = await tx.refundRequest.create({
        data: {
          orderId,
          ticketId,
          amountPaise,
          reason,
          requestedById: actor.id,
          requestedAt: this.clock.now(),
        },
      });
      await this.record(tx, actor, 'refund.requested', order, reason, { amountPaise });
      return this.view(tx, id);
    });
  }

  async approve(actor: Actor & { id: string }, id: string): Promise<RefundRequest> {
    const result = await this.decide(id, async (tx, request, order) => {
      const { amountPaise, reason, ticketId } = request;
      const payment = await checkAmount(tx, order, amountPaise);
      const now = this.clock.now();
      const refund = await giveBack(tx, order, payment, amountPaise, now, {
        staffId: actor.id,
        reason,
      });
      await tx.refundRequest.update({
        where: { id },
        data: { status: 'APPROVED', decidedById: actor.id, decidedAt: now, refundId: refund.id },
      });
      await notify(
        tx,
        order,
        now,
        `We are returning ${formatPaise(amountPaise)} for order ${order.number}`,
        'The refund goes to the way you paid. We will tell you when it is complete.',
        ticketId ?? undefined,
      );
      await this.record(tx, actor, 'refund.approved', order, reason, { amountPaise });
    });
    this.jobs.wake();
    return result;
  }

  decline(actor: Actor & { id: string }, id: string, reason: string): Promise<RefundRequest> {
    return this.decide(id, async (tx, { amountPaise }, order) => {
      await tx.refundRequest.update({
        where: { id },
        data: {
          status: 'DECLINED',
          decidedById: actor.id,
          decidedAt: this.clock.now(),
          decisionReason: reason,
        },
      });
      await this.record(tx, actor, 'refund.declined', order, reason, { amountPaise });
    });
  }

  // ---- Shared ----

  private async decide(
    id: string,
    work: (
      tx: Transaction,
      request: Prisma.RefundRequestGetPayload<object>,
      order: OrderWithPayment,
    ) => Promise<void>,
  ): Promise<RefundRequest> {
    const found = await this.prisma.refundRequest.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('Refund request not found.');
    return this.withOrder(found.orderId, async (tx, order) => {
      // Read again under the lock, because someone else may have just decided.
      const request = await tx.refundRequest.findUniqueOrThrow({ where: { id } });
      if (request.status !== 'PENDING') {
        throw new ConflictException('Someone has already decided this request.');
      }
      await work(tx, request, order);
      return this.view(tx, id);
    });
  }

  private async withOrder<T>(
    id: string,
    work: (tx: Transaction, order: OrderWithPayment) => Promise<T>,
  ): Promise<T> {
    const found = await this.prisma.customerOrder.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('Order not found.');
    return this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, found.customerId);
      const order = await tx.customerOrder.findUniqueOrThrow({
        where: { id },
        include: { payment: true },
      });
      return work(tx, order);
    });
  }

  private async view(tx: Transaction, id: string): Promise<RefundRequest> {
    return toView(await tx.refundRequest.findUniqueOrThrow({ where: { id }, include }));
  }

  private record(
    tx: Transaction,
    actor: Actor,
    action: string,
    order: OrderWithPayment,
    reason: string,
    after: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(tx, {
      actorId: actor.id,
      requestId: actor.requestId,
      action,
      entityType: 'customer_order',
      entityId: order.id,
      entityLabel: order.number,
      reason,
      after,
    });
  }
}

type OrderWithPayment = Prisma.CustomerOrderGetPayload<{ include: { payment: true } }>;

async function checkAmount(tx: Transaction, { payment }: OrderWithPayment, amountPaise: number) {
  const left = await refundableAmount(tx, payment);
  if (!payment || left === 0) {
    throw new ConflictException('There is nothing left to refund on this order.');
  }
  if (amountPaise > left) {
    throw new ConflictException(`Only ${formatPaise(left)} of this payment is left to refund.`);
  }
  return payment;
}

export async function checkTicket(tx: Transaction, id: string, orderId: string): Promise<void> {
  const ticket = await tx.ticket.findUnique({ where: { id } });
  if (ticket?.orderId !== orderId) {
    throw new BadRequestException('This ticket belongs to another order.');
  }
}

function toView(row: Prisma.RefundRequestGetPayload<{ include: typeof include }>): RefundRequest {
  return {
    id: row.id,
    order: { id: row.order.id, number: row.order.number },
    ticket: row.ticket,
    customerName: row.order.customer.name,
    amountPaise: row.amountPaise,
    reason: row.reason,
    status: row.status,
    requestedBy: row.requestedBy.name,
    requestedAt: row.requestedAt.toISOString(),
    decidedBy: row.decidedBy?.name ?? null,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    decisionReason: row.decisionReason,
  };
}
