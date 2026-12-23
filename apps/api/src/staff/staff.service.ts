import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Staff, UpdateStaff } from '@freshfactory/contracts';
import { AuditService, type Transaction } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { EMAIL_SENDER, type EmailSender } from '../email/email-sender.js';
import { twoFactorResetEmail } from '../email/templates.js';

const select = {
  id: true,
  name: true,
  email: true,
  role: true,
  active: true,
  twoFactorEnabled: true,
} as const;

/** Who is making a change. A null ID means a server command. */
export interface Actor {
  id: string | null;
  requestId?: string;
}

@Injectable()
export class StaffService {
  private readonly logger = new Logger(StaffService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(EMAIL_SENDER) private readonly email: EmailSender,
  ) {}

  async list(): Promise<{ items: Staff[]; nextCursor: null }> {
    const items = await this.prisma.staff.findMany({
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
      select,
    });
    return { items, nextCursor: null };
  }

  update(actor: Actor, id: string, { reason, ...changes }: UpdateStaff): Promise<Staff> {
    return this.prisma.$transaction(async (tx) => {
      // Locking all active owners makes two simultaneous removals wait for each other.
      const owners = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM staff WHERE role = 'OWNER_ADMIN' AND active ORDER BY id FOR UPDATE`;
      const before = await this.lock(tx, id);

      const role = changes.role ?? before.role;
      const active = changes.active ?? before.active;
      if (role === before.role && active === before.active) return before;

      const staysOwner = role === 'OWNER_ADMIN' && active;
      if (!staysOwner && owners.length === 1 && owners[0]?.id === id) {
        throw new ConflictException('There must always be one active Owner/Admin.');
      }

      const after = await tx.staff.update({ where: { id }, data: { role, active }, select });
      await tx.staffSession.deleteMany({ where: { userId: id } });
      await this.audit.record(tx, {
        actorId: actor.id,
        requestId: actor.requestId,
        action: 'staff.updated',
        entityType: 'staff',
        entityId: id,
        entityLabel: before.email,
        reason,
        before: { role: before.role, active: before.active },
        after: { role, active },
      });
      return after;
    });
  }

  async resetTwoFactor(actor: Actor, id: string, reason: string): Promise<Staff> {
    if (actor.id === id) {
      throw new ConflictException('Ask another Owner/Admin to reset your own verification.');
    }
    const staff = await this.prisma.$transaction(async (tx) => {
      const before = await this.lock(tx, id);
      const after = await tx.staff.update({
        where: { id },
        data: { twoFactorEnabled: false },
        select,
      });
      await tx.staffTwoFactor.deleteMany({ where: { userId: id } });
      await tx.staffSession.deleteMany({ where: { userId: id } });
      await this.audit.record(tx, {
        actorId: actor.id,
        requestId: actor.requestId,
        action: 'staff.two_factor_reset',
        entityType: 'staff',
        entityId: id,
        entityLabel: before.email,
        reason,
        before: { twoFactorEnabled: before.twoFactorEnabled },
        after: { twoFactorEnabled: false },
      });
      return after;
    });
    // The reset is already saved, so a mail problem must not report it as failed.
    await this.email
      .send(twoFactorResetEmail(staff.email))
      .catch(() => this.logger.error('A verification reset email could not be sent'));
    return staff;
  }

  private async lock(tx: Transaction, id: string): Promise<Staff> {
    await tx.$queryRaw`SELECT id FROM staff WHERE id = ${id} FOR UPDATE`;
    const staff = await tx.staff.findUnique({ where: { id }, select });
    if (!staff) throw new NotFoundException('Staff member not found.');
    return staff;
  }
}
