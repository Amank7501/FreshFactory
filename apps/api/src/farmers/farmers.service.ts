import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  hasPermission,
  paymentDetailsSchema,
  type Farmer,
  type FarmerAccount,
  type FarmerFilter,
  type FarmerInput,
  type FarmerRate,
  type FarmerSummary,
  type PaymentDetails,
  type StaffRole,
} from '@freshfactory/contracts';
import { AuditService, type AuditEntry, type Transaction } from '../audit/audit.service.js';
import { changedFields } from '../common/changes.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Farmer as FarmerRow, FarmerRate as RateRow } from '../generated/prisma/client.js';
import type { Actor } from '../staff/staff.service.js';
import { decrypt, encrypt } from './encryption.js';
import { documentInclude, toDocument } from './farmer-documents.service.js';
import { lockFarmer } from './lock-farmer.js';

const PAGE_SIZE = 50;
const ENTRY_LIST_SIZE = 100;
/** The audit log says that these changed, never what they were. */
const PRIVATE_FIELDS = ['name', 'phone', 'farmName', 'location', 'notes'] as const;

const dateOrNull = (value: Date | null) => value && fromDateColumn(value);
const toSummary = ({ id, name, phone, farmName, location, active }: FarmerRow): FarmerSummary => ({
  id,
  name,
  phone,
  farmName,
  location,
  active,
});
const toInput = (row: FarmerRow): FarmerInput => ({
  name: row.name,
  phone: row.phone,
  farmName: row.farmName,
  location: row.location,
  cows: row.cows,
  buffaloes: row.buffaloes,
  dailySupplyMl: row.dailySupplyMl,
  agreementFrom: dateOrNull(row.agreementFrom),
  agreementUntil: dateOrNull(row.agreementUntil),
  notes: row.notes,
  active: row.active,
});
const toColumns = (input: FarmerInput) => ({
  ...input,
  agreementFrom: input.agreementFrom && toDateColumn(input.agreementFrom),
  agreementUntil: input.agreementUntil && toDateColumn(input.agreementUntil),
});
export const toRate = (row: Omit<RateRow, 'farmerId'>): FarmerRate => ({
  startsOn: fromDateColumn(row.startsOn),
  basePaise: row.basePaise,
  standardFat: row.standardFat,
  standardSnf: row.standardSnf,
  fatStepPaise: row.fatStepPaise,
  snfStepPaise: row.snfStepPaise,
});

@Injectable()
export class FarmersService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async list({ search, active, cursor }: FarmerFilter) {
    const digits = search?.replace(/[\s()+-]/g, '').replace(/^0/, '') ?? '';
    const rows = await this.prisma.farmer.findMany({
      where: {
        active,
        ...(search && {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { farmName: { contains: search, mode: 'insensitive' } },
            ...(/^\d{4,}$/.test(digits) ? [{ phone: { contains: digits } }] : []),
          ],
        }),
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: PAGE_SIZE + 1,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    });
    const items = rows.slice(0, PAGE_SIZE).map(toSummary);
    return { items, nextCursor: rows.length > PAGE_SIZE ? items.at(-1)!.id : null };
  }

  async get(id: string, role: StaffRole): Promise<Farmer> {
    const row = await this.prisma.farmer.findUnique({
      where: { id },
      include: {
        paymentDetails: { select: { farmerId: true } },
        documents: { include: documentInclude, orderBy: { uploadedAt: 'desc' } },
      },
    });
    if (!row) throw new NotFoundException('Farmer not found.');
    return {
      ...toInput(row),
      id,
      hasPaymentDetails: row.paymentDetails !== null,
      documents: hasPermission(role, 'farmers.manage') ? row.documents.map(toDocument) : null,
    };
  }

  async create(actor: Actor, input: FarmerInput): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const { id } = await tx.farmer.create({
        data: { ...toColumns(input), createdAt: this.clock.now() },
      });
      await this.record(tx, actor, id, 'farmer.created');
      return { id };
    });
  }

  async update(actor: Actor, id: string, input: FarmerInput): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const changes = changedFields(toInput(await lockFarmer(tx, id)), input);
      if (!changes) return;
      await tx.farmer.update({ where: { id }, data: toColumns(input) });
      const before = { ...changes.before };
      const after = { ...changes.after };
      for (const field of PRIVATE_FIELDS) {
        if (!(field in after)) continue;
        delete before[field];
        after[field] = 'changed';
      }
      await this.record(tx, actor, id, 'farmer.updated', { before, after });
    });
  }

  // ---- Payment details ----

  /** Every look is recorded. */
  async readPaymentDetails(actor: Actor, id: string): Promise<{ details: PaymentDetails | null }> {
    const secret = this.secret();
    const encrypted = await this.prisma.$transaction(async (tx) => {
      const farmer = await tx.farmer.findUnique({
        where: { id },
        include: { paymentDetails: true },
      });
      if (!farmer) throw new NotFoundException('Farmer not found.');
      if (!farmer.paymentDetails) return null;
      await this.record(tx, actor, id, 'farmer.payment_details_viewed');
      return farmer.paymentDetails.encrypted;
    });
    if (encrypted === null) return { details: null };
    const text = decrypt(secret, id, encrypted);
    if (text === null) {
      throw new ConflictException(
        'These details cannot be read, because the server secret has changed. Enter them again.',
      );
    }
    return { details: paymentDetailsSchema.parse(JSON.parse(text)) };
  }

  async savePaymentDetails(actor: Actor, id: string, details: PaymentDetails): Promise<void> {
    const encrypted = encrypt(this.secret(), id, JSON.stringify(details));
    await this.prisma.$transaction(async (tx) => {
      await lockFarmer(tx, id);
      const updatedAt = this.clock.now();
      await tx.farmerPaymentDetail.upsert({
        where: { farmerId: id },
        create: { farmerId: id, encrypted, updatedAt },
        update: { encrypted, updatedAt },
      });
      await this.record(tx, actor, id, 'farmer.payment_details_changed');
    });
  }

  private secret(): string {
    if (this.env.DATA_SECRET) return this.env.DATA_SECRET;
    throw new ServiceUnavailableException(
      'Payment details are switched off until DATA_SECRET is set on the server.',
    );
  }

  // ---- Rates and money ----

  async account(id: string): Promise<FarmerAccount> {
    const farmer = await this.prisma.farmer.findUnique({
      where: { id },
      include: {
        rates: { orderBy: { startsOn: 'desc' } },
        ledger: {
          orderBy: { id: 'desc' },
          take: ENTRY_LIST_SIZE,
          include: { settlement: { select: { id: true, number: true } } },
        },
      },
    });
    if (!farmer) throw new NotFoundException('Farmer not found.');
    const { _sum } = await this.prisma.farmerLedgerEntry.aggregate({
      where: { farmerId: id },
      _sum: { amountPaise: true },
    });
    return {
      owedPaise: _sum.amountPaise ?? 0,
      entries: farmer.ledger.map(({ id: entryId, type, amountPaise, createdAt, settlement }) => ({
        id: String(entryId),
        type,
        amountPaise,
        at: createdAt.toISOString(),
        settlement,
      })),
      rates: farmer.rates.map(toRate),
    };
  }

  /** Approved settlements keep their own copy, so this changes only milk not settled yet. */
  async saveRate(actor: Actor, farmerId: string, rate: FarmerRate): Promise<FarmerAccount> {
    const { startsOn, ...terms } = rate;
    const key = { farmerId, startsOn: toDateColumn(startsOn) };
    await this.prisma.$transaction(async (tx) => {
      await lockFarmer(tx, farmerId);
      const current = await tx.farmerRate.findUnique({ where: { farmerId_startsOn: key } });
      const changes = current ? changedFields(toRate(current), rate) : { after: rate };
      if (!changes) return;
      await tx.farmerRate.upsert({
        where: { farmerId_startsOn: key },
        create: { ...key, ...terms },
        update: terms,
      });
      await this.record(tx, actor, farmerId, 'farmer.rate_set', {
        ...changes,
        after: { ...changes.after, startsOn },
      });
    });
    return this.account(farmerId);
  }

  async removeRate(actor: Actor, farmerId: string, startsOn: string): Promise<FarmerAccount> {
    const key = { farmerId, startsOn: toDateColumn(startsOn) };
    await this.prisma.$transaction(async (tx) => {
      await lockFarmer(tx, farmerId);
      const current = await tx.farmerRate.findUnique({ where: { farmerId_startsOn: key } });
      if (!current) throw new NotFoundException('Rate not found.');
      await tx.farmerRate.delete({ where: { farmerId_startsOn: key } });
      await this.record(tx, actor, farmerId, 'farmer.rate_removed', { before: toRate(current) });
    });
    return this.account(farmerId);
  }

  private record(
    tx: Transaction,
    actor: Actor,
    entityId: string,
    action: string,
    changes: Pick<AuditEntry, 'before' | 'after'> = {},
  ): Promise<void> {
    return this.audit.record(tx, {
      actorId: actor.id,
      requestId: actor.requestId,
      action,
      entityType: 'farmer',
      entityId,
      ...changes,
    });
  }
}
