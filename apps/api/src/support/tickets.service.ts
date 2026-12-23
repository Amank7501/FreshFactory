import {
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import {
  canReport,
  type CreateTicket,
  type SupportSettings,
  type Ticket,
  type TicketSummary,
} from '@freshfactory/contracts';
import type { Transaction } from '../audit/audit.service.js';
import { allowAction } from '../common/action-limiter.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn } from '../common/dates.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { lockCustomer } from '../orders/capacity.js';
import { newNumber } from '../orders/numbers.js';
import { toRefund } from '../orders/order-view.js';
import { SettingsService } from '../settings/settings.service.js';
import { TicketPhotosService } from './ticket-photos.service.js';

const LIST_SIZE = 50;
const DAY_MS = 24 * 60 * 60_000;
const TICKET_LIMIT = { max: 10, windowSeconds: 24 * 3600 };
const MESSAGE_LIMIT = { max: 40, windowSeconds: 3600 };

const summaryInclude = {
  order: { select: { id: true, number: true } },
} satisfies Prisma.TicketInclude;
const ticketInclude = {
  order: {
    select: {
      ...summaryInclude.order.select,
      payment: { select: { refunds: { orderBy: { createdAt: 'asc' } } } },
    },
  },
  // Notes are left out here, so they can never reach a customer.
  messages: { where: { isNote: false }, orderBy: { id: 'asc' } },
  photos: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.TicketInclude;

export const toTicketSummary = (
  row: Prisma.TicketGetPayload<{ include: typeof summaryInclude }>,
): TicketSummary => ({
  id: row.id,
  number: row.number,
  order: { id: row.order.id, number: row.order.number },
  type: row.type,
  status: row.status,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

/** What customers can do with their own tickets. Every query includes the customer ID. */
@Injectable()
export class TicketsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(TicketPhotosService) private readonly photos: TicketPhotosService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async list(customerId: string): Promise<{ items: TicketSummary[]; nextCursor: null }> {
    const rows = await this.prisma.ticket.findMany({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
      take: LIST_SIZE,
      include: summaryInclude,
    });
    return { items: rows.map(toTicketSummary), nextCursor: null };
  }

  async get(customerId: string, id: string): Promise<Ticket> {
    const row = await this.prisma.ticket.findFirst({
      where: { id, customerId },
      include: ticketInclude,
    });
    if (!row) throw new NotFoundException('Ticket not found.');
    const settings = await this.settings.getSupport();
    return {
      ...toTicketSummary(row),
      messages: row.messages.map((m) => ({
        id: String(m.id),
        from: m.staffId ? 'SUPPORT' : 'CUSTOMER',
        text: m.text,
        at: m.createdAt.toISOString(),
      })),
      photos: row.photos.map(({ id: photoId, width, height }) => ({ id: photoId, width, height })),
      refunds: (row.order.payment?.refunds ?? []).map(toRefund),
      result: row.result,
      canReply: this.canReply(row, settings),
      canAddPhoto: row.status !== 'SOLVED' && row.photos.length < settings.maxPhotos,
    };
  }

  async create(
    customerId: string,
    { orderId, type, text }: CreateTicket,
  ): Promise<{ id: string; number: string }> {
    const { reportDays } = await this.settings.getSupport();
    const order = await this.prisma.customerOrder.findFirst({
      where: { id: orderId, customerId },
      include: { payment: true },
    });
    if (!order) throw new NotFoundException('Order not found.');
    const wasConfirmed = order.payment?.status === 'PAID' || order.replacementForId !== null;
    const date = fromDateColumn(order.deliveryDate);
    if (!canReport({ wasConfirmed, date }, reportDays, this.clock.now())) {
      throw new ConflictException('A problem with this order can no longer be reported here.');
    }
    await this.limit('ticket', customerId, TICKET_LIMIT);

    return this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, customerId);
      await this.checkNoneOpen(tx, orderId);
      const now = this.clock.now();
      return tx.ticket.create({
        data: {
          number: newNumber('T'),
          orderId,
          customerId,
          type,
          // Quality can be a safety matter, so staff see these first.
          urgent: type === 'QUALITY',
          createdAt: now,
          updatedAt: now,
          messages: { create: { text, createdAt: now } },
        },
        select: { id: true, number: true },
      });
    });
  }

  /** A reply to a recently solved ticket opens it again. */
  async reply(customerId: string, id: string, text: string): Promise<Ticket> {
    await this.limit('ticket-message', customerId, MESSAGE_LIMIT);
    const settings = await this.settings.getSupport();
    await this.change(customerId, id, async (tx, ticket) => {
      if (!this.canReply(ticket, settings)) {
        throw new ConflictException('This ticket is closed. Report a new problem from your order.');
      }
      if (ticket.status === 'SOLVED') await this.checkNoneOpen(tx, ticket.orderId);
      const now = this.clock.now();
      await tx.ticketMessage.create({ data: { ticketId: id, text, createdAt: now } });
      await tx.ticket.update({
        where: { id },
        data: {
          updatedAt: now,
          version: { increment: 1 },
          ...(ticket.status === 'SOLVED' && { status: 'OPEN', solvedAt: null, result: null }),
        },
      });
    });
    return this.get(customerId, id);
  }

  async addPhoto(customerId: string, id: string, file: Buffer): Promise<Ticket> {
    const { maxPhotos, maxPhotoMb } = await this.settings.getSupport();
    if (file.length > maxPhotoMb * 1024 * 1024) {
      throw new PayloadTooLargeException(`Use a photo of ${maxPhotoMb} MB or less.`);
    }
    const check = async (tx: Transaction, status: string) => {
      if (status === 'SOLVED') throw new ConflictException('This ticket is already solved.');
      if ((await tx.ticketPhoto.count({ where: { ticketId: id } })) >= maxPhotos) {
        throw new ConflictException(`A ticket can have up to ${maxPhotos} photos.`);
      }
    };
    // Checked before the slow image work, and again under the lock.
    await check(this.prisma, (await this.get(customerId, id)).status);
    const photo = await this.photos.store(file);
    try {
      await this.change(customerId, id, async (tx, ticket) => {
        await check(tx, ticket.status);
        const now = this.clock.now();
        await tx.ticketPhoto.create({ data: { ticketId: id, ...photo, createdAt: now } });
        await tx.ticket.update({ where: { id }, data: { updatedAt: now } });
      });
    } catch (error) {
      await this.photos.discard(photo.fileKey);
      throw error;
    }
    return this.get(customerId, id);
  }

  // ---- Shared ----

  private canReply(
    { status, solvedAt }: { status: string; solvedAt: Date | null },
    { reopenDays }: SupportSettings,
  ): boolean {
    if (status !== 'SOLVED' || !solvedAt) return true;
    return this.clock.now().getTime() <= solvedAt.getTime() + reopenDays * DAY_MS;
  }

  private async checkNoneOpen(tx: Transaction, orderId: string): Promise<void> {
    const open = await tx.ticket.findFirst({ where: { orderId, status: { not: 'SOLVED' } } });
    if (open) {
      throw new ConflictException(
        `You already have an open ticket for this order: ${open.number}.`,
      );
    }
  }

  /** Holds the customer's lock, so replies and new tickets cannot cross each other. */
  private change(
    customerId: string,
    id: string,
    work: (tx: Transaction, ticket: Prisma.TicketGetPayload<object>) => Promise<void>,
  ): Promise<void> {
    return this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, customerId);
      const ticket = await tx.ticket.findFirst({ where: { id, customerId } });
      if (!ticket) throw new NotFoundException('Ticket not found.');
      await work(tx, ticket);
    });
  }

  private async limit(
    action: string,
    customerId: string,
    limit: { max: number; windowSeconds: number },
  ): Promise<void> {
    if (!(await allowAction(this.prisma, action, customerId, limit))) {
      throw new HttpException('Too many messages were sent. Try again later.', 429);
    }
  }
}
