import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  businessDate,
  milkAmount,
  rateOn,
  ratePerLitre,
  type ApproveSettlement,
  type CreateSettlement,
  type PaySettlement,
  type Settlement,
  type SettlementAdjustment,
  type SettlementFilter,
  type SettlementLine,
  type SettlementSummary,
} from '@freshfactory/contracts';
import { AuditService, type AuditEntry, type Transaction } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { PrismaService } from '../database/prisma.service.js';
import type { FarmerSettlement, Prisma } from '../generated/prisma/client.js';
import { newNumber } from '../orders/numbers.js';
import type { Actor } from '../staff/staff.service.js';
import { toRate } from './farmers.service.js';
import { lockFarmer } from './lock-farmer.js';

const PAGE_SIZE = 50;
const MAX_ADJUSTMENTS = 20;
/** The largest amount the database column holds, about 2 crore rupees. */
const MAX_PAISE = 2 ** 31 - 1;
type StaffActor = Actor & { id: string };

const name = { select: { name: true } };
const withFarmer = { farmer: { select: { id: true, name: true } } };
type SummaryRow = Prisma.FarmerSettlementGetPayload<{ include: typeof withFarmer }>;
const toSummary = (row: SummaryRow): SettlementSummary => ({
  id: row.id,
  number: row.number,
  farmer: row.farmer,
  status: row.status,
  from: fromDateColumn(row.from),
  to: fromDateColumn(row.to),
  totalPaise: row.totalPaise,
});
const sumOf = (rows: { amountPaise: number }[]) => rows.reduce((sum, r) => sum + r.amountPaise, 0);
const byDate = [{ date: 'asc' }, { number: 'asc' }] as const;

/**
 * Pays farmers for accepted milk. A draft holds no figures: they are worked out from the records
 * each time, and saved only when it is approved.
 */
@Injectable()
export class SettlementsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /** Drafts have no total here, because it is not fixed yet. */
  async list({ status, farmerId, cursor }: SettlementFilter) {
    const rows = await this.prisma.farmerSettlement.findMany({
      where: { status, farmerId },
      include: withFarmer,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: PAGE_SIZE + 1,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    });
    const items = rows.slice(0, PAGE_SIZE).map(toSummary);
    return { items, nextCursor: rows.length > PAGE_SIZE ? items.at(-1)!.id : null };
  }

  async get(id: string, tx: Transaction = this.prisma): Promise<Settlement> {
    const row = await tx.farmerSettlement.findUnique({
      where: { id },
      include: {
        ...withFarmer,
        preparedBy: name,
        approvedBy: name,
        paidBy: name,
        lines: { orderBy: [...byDate] },
        adjustments: { orderBy: { createdAt: 'asc' }, include: { staff: name } },
      },
    });
    if (!row) throw new NotFoundException('Settlement not found.');
    const isDraft = row.status === 'DRAFT';
    const lines = isDraft
      ? await this.draftLines(tx, row)
      : row.lines.map(({ rateStartsOn, ...line }) => ({
          collectionId: line.collectionId,
          number: line.number,
          date: fromDateColumn(line.date),
          session: line.session,
          quantityMl: line.quantityMl,
          fat: line.fat,
          snf: line.snf,
          rate: toRate({ ...line, startsOn: rateStartsOn }),
          pricePaise: line.pricePaise,
          amountPaise: line.amountPaise,
        }));
    const priced = lines.flatMap(({ amountPaise }) =>
      amountPaise === null ? [] : [{ amountPaise }],
    );
    const undecided = isDraft
      ? await tx.milkCollection.count({
          where: {
            farmerId: row.farmerId,
            date: { lte: row.to },
            status: { in: ['RECORDED', 'HELD'] },
          },
        })
      : 0;
    return {
      ...toSummary(row),
      totalPaise: isDraft
        ? priced.length === lines.length
          ? sumOf(priced) + sumOf(row.adjustments)
          : null
        : row.totalPaise,
      lines,
      adjustments: row.adjustments.map(({ id: adjustmentId, amountPaise, reason, staff }) => ({
        id: adjustmentId,
        amountPaise,
        reason,
        by: staff.name,
      })),
      undecided,
      preparedBy: row.preparedBy.name,
      approvedBy: row.approvedBy?.name ?? null,
      approvedAt: row.approvedAt?.toISOString() ?? null,
      paidOn: row.paidOn && fromDateColumn(row.paidOn),
      paidBy: row.paidBy?.name ?? null,
      reference: row.reference,
    };
  }

  async create(actor: StaffActor, { farmerId, from, to }: CreateSettlement): Promise<Settlement> {
    if (to > this.today()) throw new BadRequestException('The period must not end in the future.');
    return this.prisma.$transaction(async (tx) => {
      await lockFarmer(tx, farmerId);
      if (await tx.farmerSettlement.findFirst({ where: { farmerId, status: 'DRAFT' } })) {
        throw new ConflictException('This farmer already has a draft. Finish or delete it first.');
      }
      const row = await tx.farmerSettlement.create({
        data: {
          number: newNumber('FS'),
          farmerId,
          from: toDateColumn(from),
          to: toDateColumn(to),
          createdAt: this.clock.now(),
          preparedById: actor.id,
        },
      });
      await this.record(tx, actor, row, 'settlement.created', { after: { from, to } });
      return this.get(row.id, tx);
    });
  }

  async remove(actor: StaffActor, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const row = await this.lock(tx, id, 'DRAFT');
      await tx.farmerSettlement.delete({ where: { id } });
      await this.record(tx, actor, row, 'settlement.deleted');
    });
  }

  async addAdjustment(
    actor: StaffActor,
    settlementId: string,
    { amountPaise, reason }: SettlementAdjustment,
  ): Promise<Settlement> {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.lock(tx, settlementId, 'DRAFT');
      const { settlementAdjustment } = tx;
      if ((await settlementAdjustment.count({ where: { settlementId } })) >= MAX_ADJUSTMENTS) {
        throw new ConflictException(`A settlement can have ${MAX_ADJUSTMENTS} corrections.`);
      }
      await settlementAdjustment.create({
        data: { settlementId, amountPaise, reason, staffId: actor.id, createdAt: this.clock.now() },
      });
      await this.record(tx, actor, row, 'settlement.adjusted', { reason, after: { amountPaise } });
      return this.get(settlementId, tx);
    });
  }

  async removeAdjustment(actor: StaffActor, settlementId: string, id: string): Promise<Settlement> {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.lock(tx, settlementId, 'DRAFT');
      const found = await tx.settlementAdjustment.findFirst({ where: { id, settlementId } });
      if (!found) throw new NotFoundException('Correction not found.');
      await tx.settlementAdjustment.delete({ where: { id } });
      const before = { amountPaise: found.amountPaise, reason: found.reason };
      await this.record(tx, actor, row, 'settlement.adjustment_removed', { before });
      return this.get(settlementId, tx);
    });
  }

  async approve(
    actor: StaffActor,
    id: string,
    { totalPaise }: ApproveSettlement,
  ): Promise<Settlement> {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.lock(tx, id, 'DRAFT');
      const draft = await this.get(id, tx);
      if (draft.lines.length === 0 && draft.adjustments.length === 0) {
        throw new ConflictException('There is nothing to settle.');
      }
      if (draft.totalPaise === null) {
        throw new ConflictException('Set a rate for every collection date first.');
      }
      if (draft.totalPaise !== totalPaise) {
        throw new ConflictException('The total has changed. Reload and check it.');
      }
      if (totalPaise < 0) throw new ConflictException('The total cannot be below zero.');

      const lines = draft.lines.map(({ rate, pricePaise, amountPaise, date, ...line }) => {
        const { startsOn, ...terms } = rate!;
        return {
          ...line,
          ...terms,
          settlementId: id,
          date: toDateColumn(date),
          rateStartsOn: toDateColumn(startsOn),
          pricePaise: pricePaise!,
          amountPaise: amountPaise!,
        };
      });
      const milkPaise = sumOf(lines);
      if (milkPaise > MAX_PAISE || totalPaise > MAX_PAISE) {
        throw new ConflictException('This amount is too high. Check the rates and litres.');
      }
      const createdAt = this.clock.now();
      await tx.settlementLine.createMany({ data: lines });
      await tx.farmerSettlement.update({
        where: { id },
        data: { status: 'APPROVED', totalPaise, approvedById: actor.id, approvedAt: createdAt },
      });
      const entry = { farmerId: row.farmerId, settlementId: id, createdAt };
      await tx.farmerLedgerEntry.createMany({
        data: [
          { ...entry, type: 'MILK' as const, amountPaise: milkPaise },
          { ...entry, type: 'ADJUSTMENT' as const, amountPaise: sumOf(draft.adjustments) },
        ].filter(({ amountPaise }) => amountPaise !== 0),
      });
      await this.record(tx, actor, row, 'settlement.approved', {
        after: { totalPaise, collections: lines.length },
      });
      return this.get(id, tx);
    });
  }

  /** The money is sent outside the app. This records that it was. */
  async pay(actor: StaffActor, id: string, input: PaySettlement): Promise<Settlement> {
    const { paidOn, reference } = input;
    if (paidOn > this.today()) {
      throw new BadRequestException('The payment date must not be in the future.');
    }
    return this.prisma.$transaction(async (tx) => {
      const row = await this.lock(tx, id, 'APPROVED');
      await tx.farmerSettlement.update({
        where: { id },
        data: { status: 'PAID', paidOn: toDateColumn(paidOn), paidById: actor.id, reference },
      });
      if (row.totalPaise) {
        await tx.farmerLedgerEntry.create({
          data: {
            farmerId: row.farmerId,
            settlementId: id,
            type: 'PAYMENT',
            amountPaise: -row.totalPaise,
            createdAt: this.clock.now(),
          },
        });
      }
      await this.record(tx, actor, row, 'settlement.paid', { after: { paidOn, reference } });
      return this.get(id, tx);
    });
  }

  /**
   * Accepted milk up to the end of the period that no settlement has paid for. Milk from before the
   * period counts too, so milk accepted late is never forgotten.
   */
  private async draftLines(
    tx: Transaction,
    { farmerId, to }: FarmerSettlement,
  ): Promise<SettlementLine[]> {
    const collections = await tx.milkCollection.findMany({
      where: { farmerId, status: 'ACCEPTED', date: { lte: to }, line: null },
      orderBy: [...byDate],
    });
    const rateRows = await tx.farmerRate.findMany({ where: { farmerId } });
    const rates = rateRows.map(toRate);
    return collections.map((row) => {
      const date = fromDateColumn(row.date);
      // The database refuses accepted milk without readings.
      const [fat, snf] = [row.fat!, row.snf!];
      const rate = rateOn(rates, date) ?? null;
      const pricePaise = rate && ratePerLitre(rate, fat, snf);
      return {
        collectionId: row.id,
        number: row.number,
        date,
        session: row.session,
        quantityMl: row.quantityMl,
        fat,
        snf,
        rate,
        pricePaise,
        amountPaise: pricePaise === null ? null : milkAmount(row.quantityMl, pricePaise),
      };
    });
  }

  private async lock(tx: Transaction, id: string, expected: 'DRAFT' | 'APPROVED') {
    const found = await tx.farmerSettlement.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('Settlement not found.');
    await lockFarmer(tx, found.farmerId);
    const row = await tx.farmerSettlement.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Settlement not found.');
    if (row.status !== expected) {
      throw new ConflictException(
        {
          DRAFT: 'This settlement is not approved yet.',
          APPROVED: 'This settlement is already approved.',
          PAID: 'This settlement is already paid.',
        }[row.status],
      );
    }
    return row;
  }

  private today(): string {
    return businessDate(this.clock.now());
  }

  private record(
    tx: Transaction,
    actor: StaffActor,
    { id, number }: { id: string; number: string },
    action: string,
    changes: Pick<AuditEntry, 'before' | 'after' | 'reason'> = {},
  ): Promise<void> {
    return this.audit.record(tx, {
      actorId: actor.id,
      requestId: actor.requestId,
      action,
      entityType: 'farmer_settlement',
      entityId: id,
      entityLabel: number,
      ...changes,
    });
  }
}
