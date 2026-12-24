import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  acceptProblems,
  addDays,
  businessDate,
  businessInstant,
  hasPermission,
  testProblems,
  type Collection,
  type CollectionFilter,
  type CollectionSummary,
  type CorrectCollection,
  type CreateCollection,
  type DecideCollection,
  type MilkOverview,
  type MilkRange,
  type MilkSummary,
  type Readings,
  type StaffRole,
} from '@freshfactory/contracts';
import { AuditService, type AuditEntry, type Transaction } from '../audit/audit.service.js';
import { changedFields } from '../common/changes.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { PrismaService } from '../database/prisma.service.js';
import type { CollectionEventType, Prisma } from '../generated/prisma/client.js';
import { newNumber } from '../orders/numbers.js';
import { findTests, holdPacksOfMilk } from '../quality/batch-records.js';
import { SettingsService } from '../settings/settings.service.js';
import type { Actor } from '../staff/staff.service.js';
import { lockFarmer } from './lock-farmer.js';

const PAGE_SIZE = 50;
/** A phone's clock can be a little ahead of the server's. */
const CLOCK_DIFFERENCE_MS = 10 * 60_000;
/** A change to one of these can change the decision or the payment. */
const DECIDING_FIELDS = ['date', 'quantityMl', 'temperature', 'fat', 'snf'];
const READINGS = ['temperature', 'fat', 'snf'] as const;

type StaffActor = Actor & { id: string };
type Fields = Omit<CreateCollection, 'requestKey' | 'farmerId'>;
const withFarmer = { farmer: { select: { id: true, name: true } } };
type SummaryRow = Prisma.MilkCollectionGetPayload<{ include: typeof withFarmer }>;

const toSummary = (row: SummaryRow): CollectionSummary => ({
  id: row.id,
  number: row.number,
  farmer: row.farmer,
  status: row.status,
  date: fromDateColumn(row.date),
  session: row.session,
  quantityMl: row.quantityMl,
  temperature: row.temperature,
  fat: row.fat,
  snf: row.snf,
});
const toFields = (row: Omit<SummaryRow, 'farmer'>): Fields => ({
  session: row.session,
  date: fromDateColumn(row.date),
  minute: row.minute,
  quantityMl: row.quantityMl,
  place: row.place,
  container: row.container,
  temperature: row.temperature,
  fat: row.fat,
  snf: row.snf,
  notes: row.notes,
  forDate: fromDateColumn(row.forDate),
});
const toColumns = (fields: Fields) => ({
  ...fields,
  date: toDateColumn(fields.date),
  forDate: toDateColumn(fields.forDate),
});

@Injectable()
export class CollectionsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async list({ status, farmerId, from, to, cursor }: CollectionFilter) {
    const rows = await this.prisma.milkCollection.findMany({
      where: {
        status,
        farmerId,
        date: { gte: from && toDateColumn(from), lte: to && toDateColumn(to) },
      },
      include: withFarmer,
      orderBy: [{ date: 'desc' }, { minute: 'desc' }, { id: 'asc' }],
      take: PAGE_SIZE + 1,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    });
    const items = rows.slice(0, PAGE_SIZE).map(toSummary);
    return { items, nextCursor: rows.length > PAGE_SIZE ? items.at(-1)!.id : null };
  }

  async get(id: string): Promise<Collection> {
    const row = await this.prisma.milkCollection.findUnique({
      where: { id },
      include: {
        ...withFarmer,
        line: { select: { collectionId: true } },
        results: { orderBy: { position: 'asc' } },
        events: { orderBy: { id: 'asc' }, include: { staff: { select: { name: true } } } },
      },
    });
    if (!row) throw new NotFoundException('Collection not found.');
    return {
      ...toSummary(row),
      ...toFields(row),
      version: row.version,
      problems: await this.problems(this.prisma, row, row.results),
      isLocked: row.line !== null,
      events: row.events.map((event) => ({
        id: String(event.id),
        type: event.type,
        by: event.staff.name,
        at: event.at.toISOString(),
        reason: event.reason,
        before: event.before as Record<string, unknown> | null,
        after: event.after as Record<string, unknown> | null,
      })),
    };
  }

  async create(actor: StaffActor, input: CreateCollection): Promise<Collection> {
    const { requestKey, farmerId, ...fields } = input;
    const id = await this.prisma.$transaction(async (tx) => {
      const farmer = await lockFarmer(tx, farmerId);
      const repeated = await tx.milkCollection.findUnique({ where: { requestKey } });
      if (repeated) return repeated.id;
      if (!farmer.active) {
        throw new ConflictException('This farmer is inactive, so no milk can be recorded.');
      }
      this.checkDates(fields);
      const row = await tx.milkCollection.create({
        data: { ...toColumns(fields), number: newNumber('M'), requestKey, farmerId },
      });
      await this.addEvent(tx, actor, row.id, 'RECORDED');
      return row.id;
    });
    return this.get(id);
  }

  /** A corrected amount or reading needs a new decision, so nobody accepts milk by editing it. */
  async correct(actor: StaffActor, id: string, input: CorrectCollection): Promise<Collection> {
    const { version, reason, ...fields } = input;
    await this.change(id, version, async (tx, row) => {
      const current = toFields(row);
      const changes = changedFields(current, fields);
      if (!changes) return;
      this.checkDates(fields);
      const onlyAddsReadings = Object.keys(changes.after).every(
        (key) => READINGS.some((name) => name === key) && current[key as keyof Fields] === null,
      );
      if (!onlyAddsReadings && !reason) throw needsReason();
      const needsDecision = Object.keys(changes.after).some((key) => DECIDING_FIELDS.includes(key));
      await tx.milkCollection.update({
        where: { id },
        data: {
          ...toColumns(fields),
          version: version + 1,
          ...(needsDecision && { status: 'RECORDED' }),
        },
      });
      await this.addEvent(tx, actor, id, 'CORRECTED', reason, changes);
      await this.record(tx, actor, row, 'milk.corrected', reason, changes);
      if (needsDecision) await this.holdUses(tx, actor, row, 'was corrected');
    });
    return this.get(id);
  }

  async decide(actor: StaffActor, id: string, input: DecideCollection): Promise<Collection> {
    const { version, decision, reason } = input;
    await this.change(id, version, async (tx, row) => {
      if (row.status === decision) return;
      const isPlainAccept = decision === 'ACCEPTED' && row.status === 'RECORDED';
      if (!isPlainAccept && !reason) throw needsReason();
      if (decision === 'ACCEPTED') {
        const results = await tx.qualityResult.findMany({
          where: { collectionId: id },
          orderBy: { position: 'asc' },
        });
        const problems = await this.problems(tx, row, results);
        if (problems.length > 0) throw new ConflictException(problems.join(' '));
      }
      await tx.milkCollection.update({
        where: { id },
        data: { status: decision, version: version + 1 },
      });
      await this.addEvent(tx, actor, id, decision, reason);
      await this.record(tx, actor, row, `milk.${decision.toLowerCase()}`, reason, {
        before: { status: row.status },
        after: { status: decision },
      });
      if (decision !== 'ACCEPTED') {
        const what = decision === 'HELD' ? 'was put on hold' : 'was rejected';
        await this.holdUses(tx, actor, row, what);
      }
    });
    return this.get(id);
  }

  // ---- Totals ----

  async summary({ from, to }: MilkRange): Promise<MilkSummary> {
    const [groups, farmers] = await Promise.all([
      this.prisma.milkCollection.groupBy({
        by: ['farmerId', 'date', 'status'],
        where: { date: { gte: toDateColumn(from), lte: toDateColumn(to) } },
        _sum: { quantityMl: true },
      }),
      this.prisma.farmer.findMany({ select: { id: true, name: true } }),
    ]);
    const names = new Map(farmers.map((farmer) => [farmer.id, farmer]));
    const none = { accepted: 0, rejected: 0, held: 0, waiting: 0 };
    const total = { ...none };
    const rows = new Map<string, MilkSummary['rows'][number]>();
    for (const group of groups) {
      const date = fromDateColumn(group.date);
      const key = `${date} ${group.farmerId}`;
      const row = rows.get(key) ?? { ...none, farmer: names.get(group.farmerId)!, date };
      rows.set(key, row);
      const column = (
        { ACCEPTED: 'accepted', REJECTED: 'rejected', HELD: 'held', RECORDED: 'waiting' } as const
      )[group.status];
      row[column] += group._sum.quantityMl ?? 0;
      total[column] += group._sum.quantityMl ?? 0;
    }
    return {
      rows: [...rows.values()].sort(
        (a, b) => b.date.localeCompare(a.date) || a.farmer.name.localeCompare(b.farmer.name),
      ),
      total,
    };
  }

  async overview(role: StaffRole): Promise<MilkOverview> {
    const today = businessDate(this.clock.now());
    const { documentWarningDays } = await this.settings.getCollection();
    const { milkCollection, farmerDocument } = this.prisma;
    const [waiting, held, documents, ...days] = await Promise.all([
      milkCollection.count({ where: { status: 'RECORDED' } }),
      milkCollection.count({ where: { status: 'HELD' } }),
      hasPermission(role, 'farmers.manage')
        ? farmerDocument.findMany({
            where: {
              farmer: { active: true },
              expiresOn: { lte: toDateColumn(addDays(today, documentWarningDays)) },
            },
            orderBy: { expiresOn: 'asc' },
            take: PAGE_SIZE,
            include: withFarmer,
          })
        : [],
      this.day(today),
      this.day(addDays(today, 1)),
    ]);
    return {
      waiting,
      held,
      expiringDocuments: documents.map(({ farmer, label, expiresOn }) => ({
        farmerId: farmer.id,
        farmerName: farmer.name,
        label,
        expiresOn: fromDateColumn(expiresOn!),
      })),
      days,
    };
  }

  /** Milk for one delivery date, next to what its confirmed supply plans need. */
  private async day(date: string): Promise<MilkOverview['days'][number]> {
    const forDate = toDateColumn(date);
    const [groups, plans] = await Promise.all([
      this.prisma.milkCollection.groupBy({
        by: ['status'],
        where: { forDate },
        _sum: { quantityMl: true },
      }),
      this.prisma.supplyPlan.findMany({
        where: { date: forDate },
        orderBy: { version: 'desc' },
        distinct: ['slotId'],
        include: { lines: { select: { milkMl: true } } },
      }),
    ]);
    const amount = (status: CollectionSummary['status']) =>
      groups.find((group) => group.status === status)?._sum.quantityMl ?? 0;
    const lines = plans.flatMap((plan) => plan.lines);
    return {
      date,
      neededMl: plans.length > 0 ? lines.reduce((sum, l) => sum + (l.milkMl ?? 0), 0) : null,
      isIncomplete: lines.some((l) => l.milkMl === null),
      acceptedMl: amount('ACCEPTED'),
      waitingMl: amount('RECORDED') + amount('HELD'),
    };
  }

  // ---- Shared ----

  /** Everything that stops this milk from being accepted: its readings, then the extra tests. */
  private async problems(
    tx: Transaction,
    row: Readings,
    results: Parameters<typeof testProblems>[1],
  ): Promise<string[]> {
    const required = (await findTests(tx, null)).filter((test) => test.required);
    return [
      ...acceptProblems(row, await this.settings.getCollection()),
      ...testProblems(required, results),
    ];
  }

  /** Packs that were released with this milk wait for a new decision. */
  private holdUses(
    tx: Transaction,
    actor: StaffActor,
    { id, number }: { id: string; number: string },
    what: string,
  ): Promise<void> {
    return holdPacksOfMilk(tx, this.audit, actor, id, this.clock.now(), `Milk ${number} ${what}`);
  }

  private async change(
    id: string,
    version: number,
    work: (tx: Transaction, row: Omit<SummaryRow, 'farmer'>) => Promise<void>,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const found = await tx.milkCollection.findUnique({ where: { id } });
      if (!found) throw new NotFoundException('Collection not found.');
      await lockFarmer(tx, found.farmerId);
      const { line, ...row } = await tx.milkCollection.findUniqueOrThrow({
        where: { id },
        include: { line: { select: { collectionId: true } } },
      });
      if (line) {
        throw new ConflictException(
          'This milk is in an approved settlement. Add a correction to the next settlement.',
        );
      }
      if (row.version !== version) {
        throw new ConflictException('Someone has just changed this. Reload and check it.');
      }
      await work(tx, row);
    });
  }

  private checkDates({ date, minute, forDate }: Fields): void {
    const latest = this.clock.now().getTime() + CLOCK_DIFFERENCE_MS;
    if (businessInstant(date, minute).getTime() > latest) {
      throw new BadRequestException('The collection time is in the future.');
    }
    if (forDate < date) {
      throw new BadRequestException('The delivery date must not be before the collection date.');
    }
  }

  private async addEvent(
    tx: Transaction,
    actor: StaffActor,
    collectionId: string,
    type: CollectionEventType,
    reason?: string,
    changes: Pick<AuditEntry, 'before' | 'after'> = {},
  ): Promise<void> {
    await tx.milkCollectionEvent.create({
      data: { collectionId, type, staffId: actor.id, at: this.clock.now(), reason, ...changes },
    });
  }

  private record(
    tx: Transaction,
    actor: StaffActor,
    row: { id: string; number: string },
    action: string,
    reason: string | undefined,
    changes: Pick<AuditEntry, 'before' | 'after'>,
  ): Promise<void> {
    return this.audit.record(tx, {
      actorId: actor.id,
      requestId: actor.requestId,
      action,
      entityType: 'milk_collection',
      entityId: row.id,
      entityLabel: row.number,
      reason,
      ...changes,
    });
  }
}

const needsReason = () => new BadRequestException('Give a short reason.');
