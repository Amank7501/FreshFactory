import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  ConflictException,
  GoneException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AcceptInvitation,
  CreateInvitation,
  Invitation,
  StaffRole,
} from '@freshfactory/contracts';
import { hashPassword } from 'better-auth/crypto';
import { AuditService } from '../audit/audit.service.js';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { EMAIL_SENDER, type EmailSender } from '../email/email-sender.js';
import { invitationEmail } from '../email/templates.js';
import type { Actor } from './staff.service.js';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const pending = () => ({ acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } });
const linkProblem = () =>
  new GoneException('This invitation has expired or was already used. Ask for a new one.');

@Injectable()
export class InvitationsService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(EMAIL_SENDER) private readonly email: EmailSender,
  ) {}

  async list(): Promise<{ items: Invitation[]; nextCursor: null }> {
    const rows = await this.prisma.staffInvitation.findMany({
      where: pending(),
      orderBy: { createdAt: 'desc' },
    });
    return { items: rows.map(toInvitation), nextCursor: null };
  }

  async create(
    actor: Actor,
    { email, role }: CreateInvitation,
  ): Promise<Invitation & { link: string }> {
    const token = randomBytes(32).toString('base64url');
    const hours = this.env.STAFF_INVITATION_HOURS;

    const row = await this.prisma.$transaction(async (tx) => {
      if (await tx.staff.findUnique({ where: { email } })) {
        throw new ConflictException('This person already has a staff account.');
      }
      // A new invitation replaces any earlier one for the same email.
      await tx.staffInvitation.updateMany({
        where: { email, ...pending() },
        data: { revokedAt: new Date() },
      });
      const created = await tx.staffInvitation.create({
        data: {
          email,
          role,
          tokenHash: hashToken(token),
          expiresAt: new Date(Date.now() + hours * 3_600_000),
          invitedById: actor.id,
        },
      });
      await this.audit.record(tx, {
        actorId: actor.id,
        requestId: actor.requestId,
        action: 'staff.invited',
        entityType: 'staff_invitation',
        entityId: created.id,
        entityLabel: email,
        after: { role },
      });
      return created;
    });

    // The token sits after "#", which browsers never send to a server.
    const link = `${this.env.ADMIN_APP_URL}/accept-invitation#token=${token}`;
    await this.email.send(invitationEmail(email, role, link, hours));
    return { ...toInvitation(row), link };
  }

  async revoke(actor: Actor, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.staffInvitation.updateMany({
        where: { id, ...pending() },
        data: { revokedAt: new Date() },
      });
      if (count === 0) throw new NotFoundException('Invitation not found.');
      const { email } = await tx.staffInvitation.findUniqueOrThrow({ where: { id } });
      await this.audit.record(tx, {
        actorId: actor.id,
        requestId: actor.requestId,
        action: 'staff.invitation_revoked',
        entityType: 'staff_invitation',
        entityId: id,
        entityLabel: email,
      });
    });
  }

  async preview(token: string): Promise<{ email: string; role: StaffRole }> {
    const invitation = await this.prisma.staffInvitation.findFirst({
      where: { tokenHash: hashToken(token), ...pending() },
      select: { email: true, role: true },
    });
    if (!invitation) throw linkProblem();
    return invitation;
  }

  async accept({ token, name, password }: AcceptInvitation, requestId?: string): Promise<void> {
    const tokenHash = hashToken(token);
    await this.preview(token);
    const passwordHash = await hashPassword(password);

    await this.prisma.$transaction(async (tx) => {
      // This conditional update is what makes the link work only once.
      const { count } = await tx.staffInvitation.updateMany({
        where: { tokenHash, ...pending() },
        data: { acceptedAt: new Date() },
      });
      if (count === 0) throw linkProblem();
      const { email, role } = await tx.staffInvitation.findUniqueOrThrow({ where: { tokenHash } });

      const id = randomUUID();
      await tx.staff.create({
        data: {
          id,
          email,
          name,
          role,
          emailVerified: true,
          accounts: {
            create: {
              id: randomUUID(),
              accountId: id,
              providerId: 'credential',
              password: passwordHash,
            },
          },
        },
      });
      await this.audit.record(tx, {
        actorId: id,
        requestId,
        action: 'staff.joined',
        entityType: 'staff',
        entityId: id,
        entityLabel: email,
        after: { role },
      });
    });
  }
}

function toInvitation(row: {
  id: string;
  email: string;
  role: StaffRole;
  expiresAt: Date;
}): Invitation {
  return { id: row.id, email: row.email, role: row.role, expiresAt: row.expiresAt.toISOString() };
}
