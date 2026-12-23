import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  formatPaise,
  type AdjustBalance,
  type Balance,
  type BalanceEntryType,
  type BalanceReturn,
  type BalanceReturnStatus,
  type CreateTopUp,
  type TopUp,
} from '@freshfactory/contracts';
import { AuditService, type Transaction } from '../audit/audit.service.js';
import { allowAction } from '../common/action-limiter.js';
import { Clock } from '../common/clock.js';
import { ENV, isPrepaidOpen, type Env } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { JobsService } from '../jobs/jobs.service.js';
import { lockCustomer } from '../orders/capacity.js';
import { newNumber } from '../orders/numbers.js';
import { SettingsService } from '../settings/settings.service.js';
import type { Actor } from '../staff/staff.service.js';
import { balanceOf, finishReturn, planReturn, tellCustomer } from './balance.js';

const LIST_SIZE = 100;
const TOP_UP_LIMIT = { max: 20, windowSeconds: 3600 };
const returnInclude = {
  customer: { select: { id: true, name: true } },
  requestedBy: { select: { name: true } },
  decidedBy: { select: { name: true } },
  refunds: { select: { status: true } },
} satisfies Prisma.BalanceReturnInclude;
type ReturnRow = Prisma.BalanceReturnGetPayload<{ include: typeof returnInclude }>;

@Injectable()
export class BalanceService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(ENV) private readonly env: Env,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async get(customerId: string): Promise<Balance> {
    if (!(await this.prisma.customer.findUnique({ where: { id: customerId } }))) {
      throw new NotFoundException('Customer not found.');
    }
    const [balancePaise, entries, latest] = await Promise.all([
      balanceOf(this.prisma, customerId),
      this.prisma.ledgerEntry.findMany({
        where: { customerId, account: 'BALANCE' },
        orderBy: { id: 'desc' },
        take: LIST_SIZE,
        include: { order: { select: { id: true, number: true } } },
      }),
      this.prisma.balanceReturn.findFirst({
        where: { customerId },
        orderBy: { requestedAt: 'desc' },
        include: returnInclude,
      }),
    ]);
    return {
      balancePaise,
      entries: entries.map(({ id, type, amountPaise, createdAt, order }) => ({
        id: String(id),
        type: type as BalanceEntryType,
        amountPaise,
        at: createdAt.toISOString(),
        order,
      })),
      latestReturn: latest && {
        amountPaise: latest.amountPaise,
        status: latest.status,
        isComplete: isComplete(latest),
      },
    };
  }

  // ---- Adding money ----

  async createTopUp(customerId: string, { requestKey, amountPaise }: CreateTopUp): Promise<TopUp> {
    if (!isPrepaidOpen(this.env)) {
      throw new ServiceUnavailableException('Adding money is not open yet.');
    }
    const { minTopUpPaise, maxTopUpPaise, maxBalancePaise } =
      await this.settings.getSubscriptions();
    if (amountPaise < minTopUpPaise || amountPaise > maxTopUpPaise) {
      throw new BadRequestException(
        `Add between ${formatPaise(minTopUpPaise)} and ${formatPaise(maxTopUpPaise)}.`,
      );
    }
    if (!(await allowAction(this.prisma, 'top-up', customerId, TOP_UP_LIMIT))) {
      throw new HttpException('Too many payments were started. Try again in an hour.', 429);
    }
    const { paymentMinutes } = await this.settings.getOrders();
    const id = await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, customerId);
      const key = { customerId_requestKey: { customerId, requestKey } };
      const repeated = await tx.topUp.findUnique({ where: key });
      if (repeated) return repeated.id;
      const now = this.clock.now();
      const balance = await balanceOf(tx, customerId);
      if (balance + amountPaise > maxBalancePaise) {
        throw new ConflictException(
          `A balance can hold up to ${formatPaise(maxBalancePaise)}. You have ${formatPaise(balance)}.`,
        );
      }
      const topUp = await tx.topUp.create({
        data: {
          number: newNumber('B'),
          customerId,
          requestKey,
          amountPaise,
          createdAt: now,
          payBy: new Date(now.getTime() + paymentMinutes * 60_000),
          payment: { create: { amountPaise } },
        },
      });
      return topUp.id;
    });
    return this.getTopUp(customerId, id);
  }

  async getTopUp(customerId: string, id: string): Promise<TopUp> {
    const topUp = await this.prisma.topUp.findFirst({
      where: { id, customerId },
      include: { payment: true },
    });
    if (!topUp?.payment) throw new NotFoundException('Payment not found.');
    return { id, amountPaise: topUp.amountPaise, status: topUp.payment.status };
  }

  // ---- Returning unused money ----

  async requestReturn(
    customerId: string,
    amountPaise: number,
    by?: { staff: Actor & { id: string }; reason: string },
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      if (!(await tx.customer.findUnique({ where: { id: customerId } }))) {
        throw new NotFoundException('Customer not found.');
      }
      await lockCustomer(tx, customerId);
      const waiting = { customerId, status: 'PENDING' as const };
      if (await tx.balanceReturn.findFirst({ where: waiting })) {
        throw new ConflictException('A request to return money is already waiting.');
      }
      await checkEnough(tx, customerId, amountPaise);
      await tx.balanceReturn.create({
        data: {
          customerId,
          amountPaise,
          reason: by?.reason,
          requestedById: by?.staff.id,
          requestedAt: this.clock.now(),
        },
      });
      if (by)
        await this.record(tx, by.staff, 'balance.return_requested', customerId, by.reason, {
          amountPaise,
        });
    });
  }

  async listReturns(
    status: BalanceReturnStatus,
  ): Promise<{ items: BalanceReturn[]; nextCursor: null }> {
    const rows = await this.prisma.balanceReturn.findMany({
      where: { status },
      orderBy: status === 'PENDING' ? { requestedAt: 'asc' } : { decidedAt: 'desc' },
      take: LIST_SIZE,
      include: returnInclude,
    });
    const items = [];
    for (const row of rows) items.push(await this.toReturn(this.prisma, row));
    return { items, nextCursor: null };
  }

  /** Takes the money out of the balance and sends it back to the payments it came from. */
  async approveReturn(
    actor: Actor & { id: string },
    id: string,
    transferReference?: string,
  ): Promise<BalanceReturn> {
    const result = await this.decide(id, async (tx, row) => {
      const { customerId, amountPaise } = row;
      await checkEnough(tx, customerId, amountPaise);
      const now = this.clock.now();
      const { refunds, transferPaise } = await planReturn(tx, customerId, amountPaise, now);
      if (transferPaise > 0 && !transferReference) {
        throw new ConflictException(
          `${formatPaise(transferPaise)} cannot go back to the original payment. Pay it by bank transfer and enter the reference.`,
        );
      }
      await tx.ledgerEntry.create({
        data: {
          customerId,
          balanceReturnId: id,
          account: 'BALANCE',
          type: 'BALANCE_RETURN',
          amountPaise: -amountPaise,
          createdAt: now,
        },
      });
      await tx.balanceReturn.update({
        where: { id },
        data: {
          status: 'APPROVED',
          decidedById: actor.id,
          decidedAt: now,
          transferPaise,
          transferReference: transferPaise > 0 ? transferReference : null,
        },
      });
      for (const refund of refunds) {
        await tx.refund.create({
          data: {
            ...refund,
            balanceReturnId: id,
            reason: 'Unused balance returned',
            createdAt: now,
            nextTryAt: now,
          },
        });
      }
      if (refunds.length === 0) await finishReturn(tx, id, now);
      else {
        await tellCustomer(
          tx,
          customerId,
          now,
          `We are returning ${formatPaise(amountPaise)} from your balance`,
          'The money goes back to the way you paid. We will tell you when it is complete.',
        );
      }
      await this.record(tx, actor, 'balance.return_approved', customerId, undefined, {
        amountPaise,
        transferPaise,
      });
    });
    this.jobs.wake();
    return result;
  }

  async declineReturn(
    actor: Actor & { id: string },
    id: string,
    reason: string,
  ): Promise<BalanceReturn> {
    const result = await this.decide(id, async (tx, { customerId, amountPaise }) => {
      const now = this.clock.now();
      await tx.balanceReturn.update({
        where: { id },
        data: { status: 'DECLINED', decidedById: actor.id, decidedAt: now, decisionReason: reason },
      });
      await tellCustomer(
        tx,
        customerId,
        now,
        'Your balance was not returned',
        `Your request to return ${formatPaise(amountPaise)} was declined. The money is still in your balance. Contact us if you have a question.`,
      );
      await this.record(tx, actor, 'balance.return_declined', customerId, reason, { amountPaise });
    });
    this.jobs.wake();
    return result;
  }

  /** A correction or a goodwill credit by an Owner/Admin. */
  async adjust(
    actor: Actor & { id: string },
    customerId: string,
    { requestKey, amountPaise, reason }: AdjustBalance,
  ): Promise<Balance> {
    await this.prisma.$transaction(async (tx) => {
      if (!(await tx.customer.findUnique({ where: { id: customerId } }))) {
        throw new NotFoundException('Customer not found.');
      }
      await lockCustomer(tx, customerId);
      if (await tx.ledgerEntry.findUnique({ where: { requestKey } })) return;
      if (amountPaise < 0) await checkEnough(tx, customerId, -amountPaise);
      const now = this.clock.now();
      await tx.ledgerEntry.create({
        data: {
          customerId,
          requestKey,
          account: 'BALANCE',
          type: 'ADJUSTMENT',
          amountPaise,
          createdAt: now,
        },
      });
      if (amountPaise > 0) {
        await tx.customer.update({ where: { id: customerId }, data: { lowBalanceToldAt: null } });
      }
      const change = `${formatPaise(Math.abs(amountPaise))} ${amountPaise > 0 ? 'added to' : 'taken from'}`;
      await tellCustomer(
        tx,
        customerId,
        now,
        `${change} your balance`,
        `FreshFactory corrected your balance. It is now ${formatPaise(await balanceOf(tx, customerId))}.`,
      );
      await this.record(tx, actor, 'balance.adjusted', customerId, reason, { amountPaise });
    });
    this.jobs.wake();
    return this.get(customerId);
  }

  // ---- Shared ----

  private async decide(
    id: string,
    work: (tx: Transaction, row: ReturnRow) => Promise<void>,
  ): Promise<BalanceReturn> {
    const found = await this.prisma.balanceReturn.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('Request not found.');
    return this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, found.customerId);
      // Read again under the lock, because someone else may have just decided.
      const read = () =>
        tx.balanceReturn.findUniqueOrThrow({ where: { id }, include: returnInclude });
      const row = await read();
      if (row.status !== 'PENDING') {
        throw new ConflictException('Someone has already decided this request.');
      }
      await work(tx, row);
      return this.toReturn(tx, await read());
    });
  }

  private async toReturn(tx: Transaction, row: ReturnRow): Promise<BalanceReturn> {
    const { customer, amountPaise, status } = row;
    const transferPaise =
      status === 'PENDING'
        ? (await planReturn(tx, customer.id, amountPaise, this.clock.now())).transferPaise
        : row.transferPaise;
    return {
      id: row.id,
      customer,
      amountPaise,
      balancePaise: await balanceOf(tx, customer.id),
      transferPaise,
      transferReference: row.transferReference,
      reason: row.reason,
      status,
      isComplete: isComplete(row),
      requestedBy: row.requestedBy?.name ?? null,
      requestedAt: row.requestedAt.toISOString(),
      decidedBy: row.decidedBy?.name ?? null,
      decidedAt: row.decidedAt?.toISOString() ?? null,
      decisionReason: row.decisionReason,
    };
  }

  private record(
    tx: Transaction,
    actor: Actor,
    action: string,
    customerId: string,
    reason: string | undefined,
    after: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(tx, {
      actorId: actor.id,
      requestId: actor.requestId,
      action,
      entityType: 'customer',
      entityId: customerId,
      reason,
      after,
    });
  }
}

const isComplete = ({ status, refunds }: Pick<ReturnRow, 'status' | 'refunds'>) =>
  status === 'APPROVED' && refunds.every((refund) => refund.status === 'COMPLETED');

async function checkEnough(tx: Transaction, customerId: string, amountPaise: number) {
  const balance = await balanceOf(tx, customerId);
  if (amountPaise > balance) {
    throw new ConflictException(`The balance is only ${formatPaise(balance)}.`);
  }
}
