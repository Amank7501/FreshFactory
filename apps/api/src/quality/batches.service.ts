import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  addDays,
  businessDate,
  businessInstant,
  formatFullDate,
  formatQuantity,
  lastUseBy,
  releaseChecks,
  testProblems,
  type Batch,
  type BatchInputs,
  type BatchFilter,
  type BatchOverview,
  type BatchPack,
  type BatchSummary,
  type CorrectBatch,
  type CorrectPack,
  type CreateBatch,
  type CreatePack,
  type DecidePack,
  type HoldPack,
  type StaffRole,
  type UsableMilk,
} from '@freshfactory/contracts';
import { AuditService, type Transaction } from '../audit/audit.service.js';
import { changedFields } from '../common/changes.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { PrismaService } from '../database/prisma.service.js';
import { lockFarmer } from '../farmers/lock-farmer.js';
import type { Prisma } from '../generated/prisma/client.js';
import { newNumber } from '../orders/numbers.js';
import { removedSelect, sumOf } from '../stock/pack-counts.js';
import { SettingsService } from '../settings/settings.service.js';
import {
  addBatchEvent,
  findTests,
  holdPacks,
  lockBatch,
  packEntry,
  resultsInclude,
  toResult,
  type StaffActor,
} from './batch-records.js';
import { toRule } from './quality-settings.service.js';

const PAGE_SIZE = 50;
const CLOCK_DIFFERENCE_MS = 10 * 60_000;
/** Milk older than this is not offered for a new batch. */
const USABLE_MILK_DAYS = 14;

export const summaryInclude = {
  product: { select: { id: true, name: true, unit: true } },
  processor: true,
  packs: { orderBy: [{ packedOn: 'asc' }, { number: 'asc' }], include: { variant: true } },
} satisfies Prisma.ProcessingBatchInclude;
type SummaryRow = Prisma.ProcessingBatchGetPayload<{ include: typeof summaryInclude }>;

type PackRow = Prisma.PackBatchGetPayload<{ include: { variant: true } }>;
export const toPackSummary = (row: PackRow) => ({
  id: row.id,
  number: row.number,
  code: row.code,
  status: row.status,
  size: row.variant.size,
  packs: row.packs,
  packedOn: fromDateColumn(row.packedOn),
  useBy: row.useBy && fromDateColumn(row.useBy),
});
export const toBatchSummary = (row: SummaryRow): BatchSummary => ({
  id: row.id,
  number: row.number,
  product: row.product,
  processorName: row.processor.name,
  date: fromDateColumn(row.date),
  packs: row.packs.map(toPackSummary),
});

const recallLink = { select: { id: true, number: true } };
const detailInclude = {
  ...summaryInclude,
  product: { select: { id: true, name: true, unit: true, processRule: true } },
  packs: {
    ...summaryInclude.packs,
    include: {
      variant: true,
      recalls: { include: { recall: recallLink } },
      items: {
        where: { orderItem: { order: { status: { not: 'CANCELLED' } } } },
        select: { quantity: true },
      },
      changes: removedSelect,
    },
  },
  changes: removedSelect,
  materials: {
    orderBy: { lot: { number: 'asc' } },
    include: { lot: { include: { material: true, batches: true, changes: removedSelect } } },
  },
  byProducts: { orderBy: { position: 'asc' } },
  milk: {
    orderBy: { collection: { number: 'asc' } },
    include: {
      collection: {
        include: {
          farmer: { select: { name: true } },
          batches: true,
          changes: removedSelect,
          results: resultsInclude,
          recalls: recallLink,
        },
      },
    },
  },
  results: resultsInclude,
  recalls: recallLink,
  events: {
    orderBy: { id: 'asc' },
    include: { staff: { select: { name: true } }, packBatch: { select: { number: true } } },
  },
} satisfies Prisma.ProcessingBatchInclude;

type MilkLinks = CreateBatch['milk'];
type Fields = Omit<CreateBatch, 'requestKey' | 'milk'>;
const toColumns = (fields: Fields) => ({ ...fields, date: toDateColumn(fields.date) });

@Injectable()
export class BatchesService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async list({ status, from, to, cursor }: BatchFilter) {
    const rows = await this.prisma.processingBatch.findMany({
      where: {
        packs: status && { some: { status } },
        date: { gte: from && toDateColumn(from), lte: to && toDateColumn(to) },
      },
      include: summaryInclude,
      orderBy: [{ date: 'desc' }, { minute: 'desc' }, { id: 'asc' }],
      take: PAGE_SIZE + 1,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    });
    const items = rows.slice(0, PAGE_SIZE).map(toBatchSummary);
    return { items, nextCursor: rows.length > PAGE_SIZE ? items.at(-1)!.id : null };
  }

  async overview(): Promise<BatchOverview> {
    const { packBatch, recall, processor } = this.prisma;
    const { documentWarningDays } = await this.settings.getCollection();
    const warnUntil = addDays(businessDate(this.clock.now()), documentWarningDays);
    const [waiting, held, openRecalls, blockedPacks, licences] = await Promise.all([
      packBatch.count({ where: { status: 'WAITING' } }),
      packBatch.count({ where: { status: 'HELD' } }),
      recall.count({ where: { closedAt: null } }),
      packBatch.findMany({
        where: {
          status: { not: 'RELEASED' },
          items: {
            some: {
              orderItem: { order: { status: { in: ['CONFIRMED', 'PREPARING', 'PACKED'] } } },
            },
          },
        },
        select: { number: true, status: true },
        orderBy: { packedOn: 'desc' },
      }),
      processor.findMany({
        where: { active: true, licenceExpiresOn: { lte: toDateColumn(warnUntil) } },
        orderBy: { licenceExpiresOn: 'asc' },
      }),
    ]);
    return {
      waiting,
      held,
      openRecalls,
      blockedPacks,
      expiringLicences: licences.map(({ id, name, licenceExpiresOn }) => ({
        id,
        name,
        expiresOn: fromDateColumn(licenceExpiresOn),
      })),
    };
  }

  async usableMilk(): Promise<UsableMilk> {
    const since = addDays(businessDate(this.clock.now()), -USABLE_MILK_DAYS);
    const rows = await this.prisma.milkCollection.findMany({
      where: { status: 'ACCEPTED', date: { gte: toDateColumn(since) }, recalls: { none: {} } },
      include: {
        farmer: { select: { name: true } },
        batches: true,
        changes: removedSelect,
        results: { orderBy: { position: 'asc' } },
      },
      orderBy: [{ date: 'desc' }, { minute: 'desc' }, { id: 'asc' }],
    });
    return {
      items: rows
        .filter(({ results }) => testProblems([], results).length === 0)
        .map((row) => ({
          id: row.id,
          number: row.number,
          farmerName: row.farmer.name,
          date: fromDateColumn(row.date),
          leftMl: row.quantityMl - usedMl(row.batches) - sumOf(row.changes),
        }))
        .filter(({ leftMl }) => leftMl > 0),
    };
  }

  async get(id: string, tx: Transaction = this.prisma): Promise<Batch> {
    const row = await tx.processingBatch.findUnique({ where: { id }, include: detailInclude });
    if (!row) throw new NotFoundException('Batch not found.');
    const tests = await findTests(tx, row.productId);
    const results = row.results.map(toResult);
    const recalls = [...row.recalls, ...row.milk.flatMap(({ collection }) => collection.recalls)];
    const packRecalls = row.packs.flatMap((pack) => pack.recalls.map(({ recall }) => recall));
    const packed = row.packs.reduce((sum, pack) => sum + pack.packs * pack.variant.size, 0);
    const rule = row.product.processRule && toRule(row.product.processRule);
    const facts = {
      today: businessDate(this.clock.now()),
      milk: row.milk.map(({ collection }) => ({
        number: collection.number,
        status: collection.status,
        usedMl: usedMl(collection.batches),
        quantityMl: collection.quantityMl,
        failedTests: testProblems([], collection.results),
      })),
      process: { ...row, date: fromDateColumn(row.date) },
      licenceExpiresOn: fromDateColumn(row.processor.licenceExpiresOn),
      rule,
      testProblems: testProblems(
        tests.filter((test) => test.required),
        results,
      ),
    };
    return {
      ...toBatchSummary(row),
      product: { id: row.product.id, name: row.product.name, unit: row.product.unit },
      version: row.version,
      processorId: row.processorId,
      reference: row.reference,
      operator: row.operator,
      minute: row.minute,
      heatTemperature: row.heatTemperature,
      holdSeconds: row.holdSeconds,
      coolTemperature: row.coolTemperature,
      output: row.output,
      notes: row.notes,
      packs: row.packs.map((pack) => {
        const summary = toPackSummary(pack);
        const numbers = [...recalls, ...pack.recalls.map(({ recall }) => recall)].map(
          (recall) => recall.number,
        );
        return {
          ...summary,
          version: pack.version,
          packagingLot: pack.packagingLot,
          linked: sumOf(pack.items),
          removed: sumOf(pack.changes),
          checks: releaseChecks({ ...facts, ...summary, recalls: [...new Set(numbers)] }),
        };
      }),
      milk: row.milk.map(({ collectionId, quantityMl, collection }) => ({
        collectionId,
        number: collection.number,
        farmerName: collection.farmer.name,
        date: fromDateColumn(collection.date),
        status: collection.status,
        quantityMl,
        availableMl:
          collection.quantityMl -
          usedMl(collection.batches) -
          sumOf(collection.changes) +
          quantityMl,
      })),
      notPacked: row.output === null ? null : row.output - packed - sumOf(row.changes),
      materials: row.materials.map(({ lotId, quantity, lot }) => ({
        lotId,
        number: lot.number,
        name: lot.material.name,
        unit: lot.material.unit,
        quantity,
        available: lot.quantity - sumOf(lot.batches) - sumOf(lot.changes) + quantity,
      })),
      byProducts: row.byProducts.map(({ name, quantity, unit, outcome }) => ({
        name,
        quantity,
        unit,
        outcome,
      })),
      tests,
      results,
      needsOwner: results.some((result) => !result.passed),
      recalls: [...new Map([...recalls, ...packRecalls].map((r) => [r.id, r])).values()],
      events: row.events.map((event) => ({
        id: String(event.id),
        type: event.type,
        packNumber: event.packBatch?.number ?? null,
        by: event.staff.name,
        at: event.at.toISOString(),
        reason: event.reason,
        before: event.before as Record<string, unknown> | null,
        after: event.after as Record<string, unknown> | null,
      })),
    };
  }

  async create(actor: StaffActor, input: CreateBatch): Promise<Batch> {
    const { requestKey, milk, ...fields } = input;
    const id = await this.prisma.$transaction(async (tx) => {
      await this.lockMilk(tx, milk);
      const repeated = await tx.processingBatch.findUnique({ where: { requestKey } });
      if (repeated) return repeated.id;
      await this.checkFields(tx, fields);
      await this.checkMilk(tx, fields.date, milk);
      const row = await tx.processingBatch.create({
        data: {
          ...toColumns(fields),
          number: newNumber('BT'),
          requestKey,
          milk: { create: milk },
        },
      });
      const at = this.clock.now();
      await addBatchEvent(tx, actor, { batchId: row.id, type: 'RECORDED', at });
      return row.id;
    });
    return this.get(id);
  }

  /** Released packs need a new decision when anything about their batch changes. */
  async correct(actor: StaffActor, id: string, input: CorrectBatch): Promise<Batch> {
    const { version, reason, milk, ...fields } = input;
    await this.prisma.$transaction(async (tx) => {
      const links = await tx.processingBatchMilk.findMany({ where: { batchId: id } });
      await this.lockMilk(tx, [...links, ...milk]);
      const row = await lockBatch(tx, id);
      checkVersion(row.version, version);

      const {
        product,
        packs,
        changes: removals,
      } = await tx.processingBatch.findUniqueOrThrow({
        where: { id },
        include: {
          product: true,
          packs: { include: { variant: true } },
          changes: removedSelect,
        },
      });
      const current = {
        ...toFields(row),
        milk: await this.describeMilk(tx, row.milk),
      };
      const changes = changedFields(current, {
        ...fields,
        milk: await this.describeMilk(tx, milk),
      });
      if (!changes) return;
      const changed = Object.keys(changes.after) as (keyof typeof current)[];
      if (!reason && !changed.every((key) => current[key] === null)) throw needsReason();
      if (changed.includes('productId') && packs.length > 0) {
        throw new ConflictException('Packs are recorded, so the product cannot change.');
      }
      const packed = packs.reduce((sum, pack) => sum + pack.packs * pack.variant.size, 0);
      const gone = packed + sumOf(removals);
      if ((fields.output ?? 0) < gone) {
        throw new ConflictException(
          `Packs and written-off stock already make ${formatQuantity(gone, product.unit)}.`,
        );
      }
      if (packs.some((pack) => fromDateColumn(pack.packedOn) < fields.date)) {
        throw new ConflictException('Packs were already filled before this date.');
      }
      await this.checkFields(tx, fields, row.processorId);
      await this.saveMilk(tx, id, fields.date, row.milk, milk);
      await tx.processingBatch.update({
        where: { id },
        data: { ...toColumns(fields), version: version + 1 },
      });
      const at = this.clock.now();
      await addBatchEvent(tx, actor, { batchId: id, type: 'CORRECTED', at, reason, ...changes });
      const { before, after } = changes;
      await this.audit.record(tx, {
        actorId: actor.id,
        requestId: actor.requestId,
        action: 'batch.corrected',
        entityType: 'processing_batch',
        entityId: id,
        entityLabel: row.number,
        reason,
        before: { ...before, ...('operator' in before && { operator: 'changed' }) },
        after: { ...after, ...('operator' in after && { operator: 'changed' }) },
      });
      if (changed.some((key) => key !== 'notes')) {
        const why = `The batch was corrected${reason ? `: ${reason}` : ''}`;
        await holdPacks(tx, this.audit, actor, { batchId: id }, at, why);
      }
    });
    return this.get(id);
  }

  /** Replaces the materials and by-products. Other materials need a new release decision. */
  async setInputs(actor: StaffActor, id: string, input: BatchInputs): Promise<Batch> {
    const { version, reason, materials, byProducts } = input;
    await this.prisma.$transaction(async (tx) => {
      const row = await lockBatch(tx, id);
      checkVersion(row.version, version);
      const links = await tx.batchMaterial.findMany({ where: { batchId: id } });
      const lotIds = [...new Set([...links, ...materials].map((link) => link.lotId))];
      await tx.$queryRaw`
        SELECT id FROM material_lot WHERE id = ANY(${lotIds}) ORDER BY id FOR UPDATE`;
      const before = await this.describeInputs(tx, id);
      const kept = materials.map((material) => material.lotId);
      await tx.batchMaterial.deleteMany({ where: { batchId: id, lotId: { notIn: kept } } });
      for (const { lotId, quantity } of materials) {
        if (links.some((link) => link.lotId === lotId && link.quantity === quantity)) continue;
        await this.checkLot(tx, fromDateColumn(row.date), id, lotId, quantity);
        await tx.batchMaterial.upsert({
          where: { batchId_lotId: { batchId: id, lotId } },
          create: { batchId: id, lotId, quantity },
          update: { quantity },
        });
      }
      await tx.batchByProduct.deleteMany({ where: { batchId: id } });
      await tx.batchByProduct.createMany({
        data: byProducts.map((item, position) => ({ ...item, position, batchId: id })),
      });

      const changes = changedFields(before, await this.describeInputs(tx, id));
      if (!changes) return;
      const names = Object.keys(changes.after) as (keyof typeof before)[];
      if (!reason && names.some((name) => before[name].length > 0)) throw needsReason();
      await tx.processingBatch.update({ where: { id }, data: { version: version + 1 } });
      const at = this.clock.now();
      await addBatchEvent(tx, actor, { batchId: id, type: 'CORRECTED', at, reason, ...changes });
      await this.audit.record(tx, {
        actorId: actor.id,
        requestId: actor.requestId,
        action: 'batch.corrected',
        entityType: 'processing_batch',
        entityId: id,
        entityLabel: row.number,
        reason,
        ...changes,
      });
      if (names.includes('materials')) {
        const why = `The materials were corrected${reason ? `: ${reason}` : ''}`;
        await holdPacks(tx, this.audit, actor, { batchId: id }, at, why);
      }
    });
    return this.get(id);
  }

  private async checkLot(
    tx: Transaction,
    date: string,
    batchId: string,
    lotId: string,
    quantity: number,
  ): Promise<void> {
    const lot = await tx.materialLot.findUnique({
      where: { id: lotId },
      include: {
        material: true,
        batches: { where: { batchId: { not: batchId } } },
        changes: removedSelect,
      },
    });
    if (!lot) throw new NotFoundException('Material not found.');
    const { number, material, receivedOn, useBy } = lot;
    const label = `${material.name}, ${number}`;
    if (fromDateColumn(receivedOn) > date) {
      throw new ConflictException(`${label} arrived after the processing date.`);
    }
    if (useBy && fromDateColumn(useBy) < date) {
      throw new ConflictException(`${label} had expired on the processing date.`);
    }
    const left = lot.quantity - sumOf(lot.batches) - sumOf(lot.changes);
    if (quantity > left) {
      throw new ConflictException(`${label}: only ${formatQuantity(left, material.unit)} left.`);
    }
  }

  /** Written so that the history can be read without looking anything up. */
  private async describeInputs(tx: Transaction, batchId: string) {
    const [materials, byProducts] = await Promise.all([
      tx.batchMaterial.findMany({
        where: { batchId },
        include: { lot: { include: { material: true } } },
      }),
      tx.batchByProduct.findMany({ where: { batchId }, orderBy: { position: 'asc' } }),
    ]);
    return {
      materials: materials
        .map(({ quantity, lot: { number, material } }) => {
          return `${material.name} ${number} (${formatQuantity(quantity, material.unit)})`;
        })
        .sort(),
      byProducts: byProducts.map(({ name, quantity, unit, outcome }) => {
        return `${name} (${formatQuantity(quantity, unit)})${outcome ? `: ${outcome}` : ''}`;
      }),
    };
  }

  // ---- Packs ----

  async addPacks(actor: StaffActor, batchId: string, input: CreatePack): Promise<Batch> {
    const { requestKey, packId, reason, ...details } = input;
    await this.prisma.$transaction(async (tx) => {
      const batch = await lockBatch(tx, batchId);
      if (await tx.packBatch.findUnique({ where: { requestKey } })) return;
      const variant = await tx.productVariant.findFirst({
        where: { id: packId, productId: batch.productId },
      });
      if (!variant) throw new BadRequestException('This pack size is not of this product.');
      const number = newNumber('PK');
      const source = { ...batch, date: fromDateColumn(batch.date) };
      const fields = await this.checkPacks(tx, source, variant.size, details, reason);
      const code = fields.code || number;
      const pack = await tx.packBatch.create({
        data: {
          ...toPackColumns(fields),
          code,
          number,
          requestKey,
          batchId,
          variantId: packId,
        },
      });
      await addBatchEvent(tx, actor, {
        batchId,
        packBatchId: pack.id,
        type: 'PACKED',
        at: this.clock.now(),
        reason,
        after: { size: variant.size, ...fields, code },
      });
    });
    return this.get(batchId);
  }

  async correctPacks(actor: StaffActor, id: string, input: CorrectPack): Promise<Batch> {
    const { version, reason, ...details } = input;
    return this.changePack(id, version, async (tx, pack, batch) => {
      if (pack.status === 'RECALLED' || pack.status === 'REJECTED') {
        throw new ConflictException('Rejected and recalled packs cannot be corrected.');
      }
      const saved = batch.packs.find((p) => p.id === id)!;
      const source = { ...batch, productId: batch.product.id };
      const fields = await this.checkPacks(tx, source, saved.size, details, reason, pack);
      const gone = saved.linked + saved.removed;
      if (fields.packs < gone) {
        throw new ConflictException(`${gone} of these packs are in orders or written off.`);
      }
      const changes = changedFields(toPackFields(pack), {
        ...fields,
        code: fields.code || pack.number,
      });
      if (!changes) return;
      await tx.packBatch.update({
        where: { id },
        data: { ...toPackColumns(fields), code: fields.code || pack.number, version: version + 1 },
      });
      const at = this.clock.now();
      await addBatchEvent(tx, actor, {
        batchId: pack.batchId,
        packBatchId: id,
        type: 'PACKS_CORRECTED',
        at,
        reason,
        ...changes,
      });
      await this.audit.record(tx, {
        ...packEntry(actor, pack, 'packs.corrected'),
        reason,
        ...changes,
      });
      await holdPacks(tx, this.audit, actor, { id }, at, `The packs were corrected: ${reason}`);
    });
  }

  hold(actor: StaffActor, id: string, { version, reason }: HoldPack): Promise<Batch> {
    return this.changePack(id, version, async (tx, pack) => {
      if (pack.status === 'HELD') return;
      await this.setStatus(tx, actor, pack, 'HELD', reason);
    });
  }

  decide(
    actor: StaffActor,
    role: StaffRole,
    id: string,
    { version, decision, reason }: DecidePack,
  ): Promise<Batch> {
    return this.changePack(id, version, async (tx, pack, batch) => {
      if (pack.status === decision) return;
      if (decision === 'REJECTED') {
        if (!reason) throw needsReason();
        return this.setStatus(tx, actor, pack, decision, reason);
      }
      const { checks } = batch.packs.find((p) => p.id === id)!;
      const problems = checks.flatMap(({ name, problems }) =>
        problems.map((problem) => `${name}: ${problem}`),
      );
      if (problems.length > 0) throw new ConflictException(problems.join(' '));
      if (batch.needsOwner && role !== 'OWNER_ADMIN') {
        throw new ForbiddenException('A test failed earlier, so only an Owner/Admin can release.');
      }
      if (!reason && pack.status !== 'WAITING') throw needsReason();
      const rule = await tx.processRule.findUniqueOrThrow({
        where: { productId: batch.product.id },
      });
      const limits = batch.tests.map(({ name, min, max, required }) => ({
        name,
        min,
        max,
        required,
      }));
      return this.setStatus(tx, actor, pack, decision, reason, {
        ...toRule(rule),
        tests: limits,
      });
    });
  }

  private async setStatus(
    tx: Transaction,
    actor: StaffActor,
    { id, number, batchId, status, version }: PackRow,
    next: 'RELEASED' | 'HELD' | 'REJECTED',
    reason?: string,
    after?: Prisma.InputJsonObject,
  ): Promise<void> {
    await tx.packBatch.update({ where: { id }, data: { status: next, version: version + 1 } });
    const at = this.clock.now();
    await addBatchEvent(tx, actor, { batchId, packBatchId: id, type: next, at, reason, after });
    await this.audit.record(tx, {
      ...packEntry(actor, { id, number }, `packs.${next.toLowerCase()}`),
      reason,
      before: { packStatus: status },
      after: { packStatus: next },
    });
  }

  private async changePack(
    id: string,
    version: number,
    work: (tx: Transaction, pack: PackRow, batch: Batch) => Promise<void>,
  ): Promise<Batch> {
    const batchId = await this.prisma.$transaction(async (tx) => {
      const found = await tx.packBatch.findUnique({ where: { id } });
      if (!found) throw new NotFoundException('Packs not found.');
      await lockBatch(tx, found.batchId);
      // Orders lock this row while they are linked, so the counts below stay true.
      await tx.$queryRaw`SELECT id FROM pack_batch WHERE id = ${id} FOR UPDATE`;
      const pack = await tx.packBatch.findUniqueOrThrow({
        where: { id },
        include: { variant: true },
      });
      checkVersion(pack.version, version);
      if (pack.status === 'RECALLED') {
        throw new ConflictException('Recalled packs cannot change.');
      }
      await work(tx, pack, await this.get(pack.batchId, tx));
      return pack.batchId;
    });
    return this.get(batchId);
  }

  /** Returns the details with the use-by date filled in. */
  private async checkPacks(
    tx: Transaction,
    batch: { id: string; productId: string; date: string; output: number | null },
    size: number,
    details: PackDetails,
    reason: string | undefined,
    current?: PackRow,
  ): Promise<PackDetails> {
    const { packedOn, packs } = details;
    if (packedOn < batch.date || packedOn > businessDate(this.clock.now())) {
      throw new BadRequestException(
        'The packing date must be from the processing date until today.',
      );
    }
    if (batch.output === null) {
      throw new ConflictException('Enter how much the batch produced first.');
    }
    const others = await tx.packBatch.findMany({
      where: { batchId: batch.id, id: { not: current?.id } },
      include: { variant: true },
    });
    const filled = others.reduce((sum, pack) => sum + pack.packs * pack.variant.size, 0);
    const removed = await tx.stockChange.findMany({ where: { batchId: batch.id } });
    if (filled + packs * size + sumOf(removed) > batch.output) {
      throw new ConflictException('These packs hold more than the batch has left.');
    }

    const rule = await tx.processRule.findUnique({ where: { productId: batch.productId } });
    const last = rule && lastUseBy(packedOn, rule);
    const useBy = details.useBy ?? last;
    if (useBy && useBy < packedOn) {
      throw new BadRequestException('The use-by date is before the packing date.');
    }
    if (useBy && last && useBy > last) {
      throw new BadRequestException(`The last use-by date allowed is ${formatFullDate(last)}.`);
    }
    if (useBy && last && useBy < last && !reason) {
      throw new BadRequestException('Give a short reason for the earlier use-by date.');
    }
    return { ...details, useBy };
  }

  // ---- Milk ----

  /** Milk is locked through its farmer, in the same order everywhere. */
  private async lockMilk(tx: Transaction, links: { collectionId: string }[]): Promise<void> {
    const rows = await tx.milkCollection.findMany({
      where: { id: { in: links.map((link) => link.collectionId) } },
      select: { farmerId: true },
    });
    for (const farmerId of [...new Set(rows.map((row) => row.farmerId))].sort()) {
      await lockFarmer(tx, farmerId);
    }
  }

  /** Links that stay as they are are not checked again, so a batch with held milk can be corrected. */
  private async saveMilk(
    tx: Transaction,
    batchId: string,
    date: string,
    current: MilkLinks,
    next: MilkLinks,
  ): Promise<void> {
    const amount = (links: MilkLinks, id: string) =>
      links.find((link) => link.collectionId === id)?.quantityMl;
    const removed = current.filter(({ collectionId }) => amount(next, collectionId) === undefined);
    await tx.processingBatchMilk.deleteMany({
      where: { batchId, collectionId: { in: removed.map((link) => link.collectionId) } },
    });
    const changed = next.filter(
      ({ collectionId, quantityMl }) => amount(current, collectionId) !== quantityMl,
    );
    await this.checkMilk(tx, date, changed, batchId);
    for (const { collectionId, quantityMl } of changed) {
      await tx.processingBatchMilk.upsert({
        where: { batchId_collectionId: { batchId, collectionId } },
        create: { batchId, collectionId, quantityMl },
        update: { quantityMl },
      });
    }
    const late = await tx.processingBatchMilk.count({
      where: { batchId, collection: { date: { gt: toDateColumn(date) } } },
    });
    if (late > 0) throw processedTooEarly();
  }

  private async checkMilk(
    tx: Transaction,
    date: string,
    links: MilkLinks,
    batchId?: string,
  ): Promise<void> {
    const rows = await tx.milkCollection.findMany({
      where: { id: { in: links.map((link) => link.collectionId) } },
      include: {
        batches: { where: { batchId: { not: batchId } } },
        changes: removedSelect,
        results: { orderBy: { position: 'asc' } },
        recalls: { select: { id: true } },
      },
    });
    for (const { collectionId, quantityMl } of links) {
      const row = rows.find((r) => r.id === collectionId);
      if (!row) throw new NotFoundException('Collection not found.');
      if (row.status !== 'ACCEPTED') {
        throw new ConflictException(`${row.number} is not accepted.`);
      }
      const [failed] = testProblems([], row.results);
      if (failed) throw new ConflictException(`${row.number}: ${failed}`);
      if (row.recalls.length > 0) throw new ConflictException(`${row.number} is recalled.`);
      if (fromDateColumn(row.date) > date) throw processedTooEarly();
      const left = row.quantityMl - usedMl(row.batches) - sumOf(row.changes);
      if (quantityMl > left) {
        throw new ConflictException(`${row.number}: only ${formatQuantity(left, 'ML')} left.`);
      }
    }
  }

  /** Written so that the history can be read without looking anything up. */
  private async describeMilk(tx: Transaction, links: MilkLinks): Promise<string[]> {
    const rows = await tx.milkCollection.findMany({
      where: { id: { in: links.map((link) => link.collectionId) } },
      select: { id: true, number: true },
    });
    const numbers = new Map(rows.map((row) => [row.id, row.number]));
    return links
      .map((l) => `${numbers.get(l.collectionId)} (${formatQuantity(l.quantityMl, 'ML')})`)
      .sort();
  }

  private async checkFields(
    tx: Transaction,
    { productId, processorId, date, minute }: Fields,
    currentProcessorId?: string,
  ): Promise<void> {
    if (!(await tx.product.findUnique({ where: { id: productId } }))) {
      throw new NotFoundException('Product not found.');
    }
    const processor = await tx.processor.findUnique({ where: { id: processorId } });
    if (!processor) throw new NotFoundException('Processor not found.');
    if (!processor.active && processorId !== currentProcessorId) {
      throw new ConflictException('This processor is not in use any more.');
    }
    const latest = this.clock.now().getTime() + CLOCK_DIFFERENCE_MS;
    if (businessInstant(date, minute).getTime() > latest) {
      throw new BadRequestException('The processing time is in the future.');
    }
  }
}

type PackDetails = Pick<BatchPack, 'packs' | 'packedOn' | 'useBy' | 'code' | 'packagingLot'>;

const toPackFields = (row: PackRow): PackDetails => ({
  packs: row.packs,
  packedOn: fromDateColumn(row.packedOn),
  useBy: row.useBy && fromDateColumn(row.useBy),
  code: row.code,
  packagingLot: row.packagingLot,
});
const toPackColumns = ({ packedOn, useBy, ...fields }: PackDetails) => ({
  ...fields,
  packedOn: toDateColumn(packedOn),
  useBy: useBy && toDateColumn(useBy),
});
const toFields = (row: Prisma.ProcessingBatchGetPayload<object>): Fields => ({
  productId: row.productId,
  processorId: row.processorId,
  reference: row.reference,
  operator: row.operator,
  date: fromDateColumn(row.date),
  minute: row.minute,
  heatTemperature: row.heatTemperature,
  holdSeconds: row.holdSeconds,
  coolTemperature: row.coolTemperature,
  output: row.output,
  notes: row.notes,
});

const usedMl = (links: { quantityMl: number }[]) =>
  links.reduce((sum, link) => sum + link.quantityMl, 0);
const needsReason = () => new BadRequestException('Give a short reason.');
const processedTooEarly = () =>
  new BadRequestException('The milk was collected after the processing date.');
function checkVersion(current: number, seen: number): void {
  if (current !== seen) {
    throw new ConflictException('Someone has just changed this. Reload and check it.');
  }
}
