import { Inject, Injectable } from '@nestjs/common';
import type { AuditEvent } from '@freshfactory/contracts';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';

export type Transaction = Prisma.TransactionClient;

export interface AuditEntry {
  /** Null when a server command makes the change. */
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  entityLabel?: string;
  reason?: string;
  before?: Prisma.InputJsonObject;
  after?: Prisma.InputJsonObject;
  requestId?: string;
}

const PAGE_SIZE = 50;

@Injectable()
export class AuditService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Takes the caller's transaction, so a change and its record are saved together or not at all. */
  async record(tx: Transaction, entry: AuditEntry): Promise<void> {
    await tx.auditEvent.create({ data: entry });
  }

  async list(cursor?: bigint): Promise<{ items: AuditEvent[]; nextCursor: string | null }> {
    const rows = await this.prisma.auditEvent.findMany({
      where: cursor ? { id: { lt: cursor } } : {},
      orderBy: { id: 'desc' },
      take: PAGE_SIZE + 1,
      include: { actor: { select: { name: true } } },
    });
    const page = rows.slice(0, PAGE_SIZE);
    return {
      items: page.map(({ actor, ...row }) => ({
        id: String(row.id),
        occurredAt: row.occurredAt.toISOString(),
        actorName: actor?.name ?? null,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        entityLabel: row.entityLabel,
        reason: row.reason,
        before: row.before as AuditEvent['before'],
        after: row.after as AuditEvent['after'],
      })),
      nextCursor: rows.length > PAGE_SIZE ? String(page.at(-1)?.id) : null,
    };
  }
}
