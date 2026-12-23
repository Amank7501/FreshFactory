import { Inject, Injectable } from '@nestjs/common';
import type { Notification } from '@freshfactory/contracts';
import { Clock } from '../common/clock.js';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { EMAIL_SENDER, type EmailSender } from '../email/email-sender.js';
import { orderEmail } from '../email/templates.js';

const LIST_SIZE = 50;
const MAX_EMAIL_TRIES = 8;

@Injectable()
export class NotificationsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(EMAIL_SENDER) private readonly sender: EmailSender,
    @Inject(ENV) private readonly env: Env,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /** The newest messages. */
  async list(customerId: string): Promise<{ items: Notification[]; nextCursor: null }> {
    const rows = await this.prisma.notification.findMany({
      where: { customerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: LIST_SIZE,
    });
    return {
      items: rows.map(({ id, orderId, ticketId, subscriptionId, ...row }) => ({
        id,
        orderId,
        ticketId,
        subscriptionId,
        title: row.title,
        text: row.text,
        createdAt: row.createdAt.toISOString(),
        read: row.readAt !== null,
      })),
      nextCursor: null,
    };
  }

  async markAllRead(customerId: string): Promise<void> {
    await this.prisma.notification.updateMany({
      where: { customerId, readAt: null },
      data: { readAt: this.clock.now() },
    });
  }

  async dueEmails(): Promise<string[]> {
    const rows = await this.prisma.notification.findMany({
      where: { nextEmailAt: { lte: this.clock.now() } },
      orderBy: { createdAt: 'asc' },
      take: 100,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async email(id: string): Promise<void> {
    const now = this.clock.now();
    const row = await this.prisma.notification.findUniqueOrThrow({
      where: { id },
      include: { customer: { select: { email: true } } },
    });
    if (!row.nextEmailAt || row.nextEmailAt > now) return;
    const tries = row.emailTries + 1;
    // Claimed before sending, so two servers do not send the same email.
    const { count } = await this.prisma.notification.updateMany({
      where: { id, nextEmailAt: row.nextEmailAt },
      data: {
        emailTries: tries,
        nextEmailAt:
          tries >= MAX_EMAIL_TRIES ? null : new Date(now.getTime() + 2 ** tries * 60_000),
      },
    });
    if (count === 0) return;
    const link = `${this.env.CUSTOMER_APP_URL}/${pageOf(row)}`;
    await this.sender.send(orderEmail(row.customer.email, row.title, row.text, link));
    await this.prisma.notification.update({ where: { id }, data: { nextEmailAt: null } });
  }
}

function pageOf({
  ticketId,
  orderId,
  subscriptionId,
}: Pick<Notification, 'ticketId' | 'orderId' | 'subscriptionId'>): string {
  if (ticketId) return `support/${ticketId}`;
  if (orderId) return `orders/${orderId}`;
  return subscriptionId ? `plans/${subscriptionId}` : 'balance';
}
