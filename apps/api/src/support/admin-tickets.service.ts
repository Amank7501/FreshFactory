import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  hasPermission,
  staffRoles,
  type AdminTicket,
  type AdminTicketMessage,
  type AdminTicketSummary,
  type SolveTicket,
  type UpdateTicket,
} from '@freshfactory/contracts';
import { AuditService, type AuditEntry, type Transaction } from '../audit/audit.service.js';
import { changedFields } from '../common/changes.js';
import { Clock } from '../common/clock.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { JobsService } from '../jobs/jobs.service.js';
import { lockCustomer } from '../orders/capacity.js';
import { notify } from '../orders/order-changes.js';
import type { Actor } from '../staff/staff.service.js';
import { toTicketSummary } from './tickets.service.js';

const PAGE_SIZE = 50;
const handlingRoles = staffRoles.filter((role) => hasPermission(role, 'tickets.handle'));

const summaryInclude = {
  order: { select: { id: true, number: true } },
  customer: { select: { name: true } },
  owner: { select: { name: true } },
} satisfies Prisma.TicketInclude;
type SummaryRow = Prisma.TicketGetPayload<{ include: typeof summaryInclude }>;
type StaffActor = Actor & { id: string };

@Injectable()
export class AdminTicketsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /** Unsolved tickets with urgent and older ones first, or the latest solved ones. */
  async list(
    staffId: string,
    { solved, mine, cursor }: { solved: boolean; mine: boolean; cursor?: string },
  ): Promise<{ items: AdminTicketSummary[]; nextCursor: string | null }> {
    const rows = await this.prisma.ticket.findMany({
      where: {
        status: solved ? 'SOLVED' : { not: 'SOLVED' },
        ownerId: mine ? staffId : undefined,
      },
      orderBy: solved
        ? [{ solvedAt: 'desc' }, { id: 'desc' }]
        : [{ urgent: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
      take: PAGE_SIZE + 1,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      include: summaryInclude,
    });
    const page = rows.slice(0, PAGE_SIZE);
    return {
      items: page.map(toAdminSummary),
      nextCursor: rows.length > PAGE_SIZE ? page.at(-1)!.id : null,
    };
  }

  async get(id: string, tx: Transaction = this.prisma): Promise<AdminTicket> {
    const row = await tx.ticket.findUnique({
      where: { id },
      include: {
        ...summaryInclude,
        messages: { orderBy: { id: 'asc' }, include: { staff: { select: { name: true } } } },
        photos: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!row) throw new NotFoundException('Ticket not found.');
    return {
      ...toAdminSummary(row),
      version: row.version,
      ownerId: row.ownerId,
      customerId: row.customerId,
      messages: row.messages.map((m) => ({
        id: String(m.id),
        from: m.isNote ? 'NOTE' : m.staffId ? 'STAFF' : 'CUSTOMER',
        staffName: m.staff?.name ?? null,
        text: m.text,
        at: m.createdAt.toISOString(),
      })),
      photos: row.photos.map(({ id: photoId, width, height }) => ({ id: photoId, width, height })),
      result: row.result,
    };
  }

  async owners(): Promise<{ items: { id: string; name: string }[] }> {
    const items = await this.prisma.staff.findMany({
      where: { active: true, role: { in: handlingRoles } },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    });
    return { items };
  }

  update(
    actor: StaffActor,
    id: string,
    { version, ownerId, status }: UpdateTicket,
  ): Promise<AdminTicket> {
    return this.change(id, version, async (tx, ticket) => {
      if (ownerId) {
        const owner = await tx.staff.findUnique({ where: { id: ownerId } });
        if (!owner?.active || !handlingRoles.includes(owner.role)) {
          throw new ConflictException('Choose someone who can handle tickets.');
        }
      }
      if (ticket.status === 'SOLVED' && status) await this.checkNoneOpen(tx, ticket.orderId);
      const next = {
        ownerId: ownerId === undefined ? ticket.ownerId : ownerId,
        status: status ?? ticket.status,
      };
      const isReopened = ticket.status === 'SOLVED' && next.status !== 'SOLVED';
      await tx.ticket.update({
        where: { id },
        data: { ...next, ...(isReopened && { solvedAt: null, result: null }) },
      });
      const names = await tx.staff.findMany({
        where: { id: { in: [ticket.ownerId, next.ownerId].filter((v) => v !== null) } },
        select: { id: true, name: true },
      });
      const describe = (state: { ownerId: string | null; status: string }) => ({
        ticketOwner: names.find((n) => n.id === state.ownerId)?.name ?? null,
        ticketStatus: state.status,
      });
      const changes = changedFields(describe(ticket), describe(next));
      if (changes) await this.record(tx, actor, 'ticket.updated', ticket, changes);
    });
  }

  /** A first reply also takes the ticket, so nobody has to do that separately. */
  async addMessage(
    actor: StaffActor,
    id: string,
    { text, isNote }: AdminTicketMessage,
  ): Promise<AdminTicket> {
    const result = await this.change(id, null, async (tx, ticket) => {
      const now = this.clock.now();
      await tx.ticketMessage.create({
        data: { ticketId: id, staffId: actor.id, isNote, text, createdAt: now },
      });
      if (isNote) return;
      if (ticket.status === 'SOLVED') {
        throw new ConflictException('This ticket is solved. Reopen it before replying.');
      }
      await tx.ticket.update({
        where: { id },
        data: { status: 'IN_PROGRESS', ownerId: ticket.ownerId ?? actor.id },
      });
      await this.tell(tx, ticket, `Reply to your ticket ${ticket.number}`, text);
    });
    this.jobs.wake();
    return result;
  }

  async solve(
    actor: StaffActor,
    id: string,
    { version, result: text }: SolveTicket,
  ): Promise<AdminTicket> {
    const result = await this.change(id, version, async (tx, ticket) => {
      if (ticket.status === 'SOLVED') throw new ConflictException('This ticket is already solved.');
      await tx.ticket.update({
        where: { id },
        data: {
          status: 'SOLVED',
          solvedAt: this.clock.now(),
          result: text,
          ownerId: ticket.ownerId ?? actor.id,
        },
      });
      await this.tell(tx, ticket, `Your ticket ${ticket.number} is solved`, text);
      await this.record(tx, actor, 'ticket.solved', ticket, {
        before: { ticketStatus: ticket.status },
        after: { ticketStatus: 'SOLVED' },
      });
    });
    this.jobs.wake();
    return result;
  }

  // ---- Shared ----

  /** Refuses a change made from an older view of the ticket. */
  private async change(
    id: string,
    version: number | null,
    work: (tx: Transaction, ticket: Prisma.TicketGetPayload<object>) => Promise<void>,
  ): Promise<AdminTicket> {
    const found = await this.prisma.ticket.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('Ticket not found.');
    return this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, found.customerId);
      const ticket = await tx.ticket.findUniqueOrThrow({ where: { id } });
      if (version !== null && ticket.version !== version) {
        throw new ConflictException('This ticket has changed. Check it again and retry.');
      }
      await work(tx, ticket);
      await tx.ticket.update({
        where: { id },
        data: { version: { increment: 1 }, updatedAt: this.clock.now() },
      });
      return this.get(id, tx);
    });
  }

  private async checkNoneOpen(tx: Transaction, orderId: string): Promise<void> {
    if (await tx.ticket.findFirst({ where: { orderId, status: { not: 'SOLVED' } } })) {
      throw new ConflictException('This order already has another open ticket.');
    }
  }

  private tell(
    tx: Transaction,
    { id, orderId, customerId }: { id: string; orderId: string; customerId: string },
    title: string,
    text: string,
  ): Promise<void> {
    return notify(tx, { id: orderId, customerId }, this.clock.now(), title, text, id);
  }

  private record(
    tx: Transaction,
    actor: StaffActor,
    action: string,
    ticket: { id: string; number: string },
    changes: Pick<AuditEntry, 'before' | 'after'>,
  ): Promise<void> {
    return this.audit.record(tx, {
      actorId: actor.id,
      requestId: actor.requestId,
      action,
      entityType: 'ticket',
      entityId: ticket.id,
      entityLabel: ticket.number,
      ...changes,
    });
  }
}

const toAdminSummary = (row: SummaryRow): AdminTicketSummary => ({
  ...toTicketSummary(row),
  urgent: row.urgent,
  customerName: row.customer.name,
  ownerName: row.owner?.name ?? null,
});
