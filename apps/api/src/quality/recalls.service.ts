import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  hasPermission,
  type CloseRecall,
  type CountRecall,
  type Recall,
  type RecallMessage,
  type RecallNote,
  type RecallSummary,
  type StaffRole,
  type StartRecall,
} from '@freshfactory/contracts';
import { AuditService, type AuditEntry, type Transaction } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { PrismaService } from '../database/prisma.service.js';
import { lockFarmer } from '../farmers/lock-farmer.js';
import type { Prisma, RecallEventType } from '../generated/prisma/client.js';
import { JobsService } from '../jobs/jobs.service.js';
import { notify } from '../orders/order-changes.js';
import { newNumber } from '../orders/numbers.js';
import { findAffectedOrders, forRole, type AffectedOrder } from './affected-orders.js';
import { addBatchEvent, lockBatches, packEntry, type StaffActor } from './batch-records.js';
import { toPackSummary } from './batches.service.js';

const LIST_SIZE = 200;
const sourceInclude = {
  collection: { select: { id: true, number: true } },
  batch: { select: { id: true, number: true } },
  packBatch: { select: { id: true, number: true, batchId: true } },
} satisfies Prisma.RecallInclude;
type SummaryRow = Prisma.RecallGetPayload<{ include: typeof sourceInclude }>;

function sourceOf({ collection, batch, packBatch }: SummaryRow) {
  if (collection) return { source: 'MILK' as const, ...collection };
  if (batch) return { source: 'BATCH' as const, ...batch };
  // Packs are shown on the page of their batch.
  return { source: 'PACKS' as const, id: packBatch!.batchId, number: packBatch!.number };
}
const toSummary = (row: SummaryRow): RecallSummary => ({
  id: row.id,
  number: row.number,
  open: row.closedAt === null,
  startedAt: row.startedAt.toISOString(),
  reason: row.reason,
  sourceNumber: sourceOf(row).number,
});

/** Starting a recall blocks its packs for good. It never changes what a farmer is paid. */
@Injectable()
export class RecallsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async list() {
    const rows = await this.prisma.recall.findMany({
      include: sourceInclude,
      orderBy: [{ closedAt: { sort: 'desc', nulls: 'first' } }, { startedAt: 'desc' }],
      take: LIST_SIZE,
    });
    return { items: rows.map(toSummary), nextCursor: null };
  }

  async get(id: string, role: StaffRole): Promise<Recall> {
    const row = await this.prisma.recall.findUnique({
      where: { id },
      include: {
        ...sourceInclude,
        startedBy: { select: { name: true } },
        closedBy: { select: { name: true } },
        packs: {
          orderBy: { packBatch: { number: 'asc' } },
          include: {
            packBatch: { include: { variant: { include: { product: true } } } },
          },
        },
        events: { orderBy: { id: 'asc' }, include: { staff: { select: { name: true } } } },
      },
    });
    if (!row) throw new NotFoundException('Recall not found.');
    const { orders, possibleOrders } = await findAffectedOrders(
      this.prisma,
      row.packs.map((pack) => pack.packBatchId),
    );
    const canSeeCustomers = hasPermission(role, 'customer.view');
    const { source, id: sourceId } = sourceOf(row);
    return {
      ...toSummary(row),
      source,
      sourceId,
      startedBy: row.startedBy.name,
      result: row.result,
      closedBy: row.closedBy?.name ?? null,
      packs: row.packs.map(({ packBatch, kept, destroyed, lost }) => ({
        ...toPackSummary(packBatch),
        batchId: packBatch.batchId,
        productName: packBatch.variant.product.name,
        unit: packBatch.variant.product.unit,
        kept,
        destroyed,
        lost,
      })),
      orders: forRole(orders, canSeeCustomers),
      possibleOrders: forRole(possibleOrders, canSeeCustomers),
      customers: {
        affected: toMessage(orders).size,
        withPossible: toMessage([...orders, ...possibleOrders]).size,
      },
      events: row.events.map((event) => ({
        id: String(event.id),
        type: event.type,
        by: event.staff.name,
        at: event.at.toISOString(),
        text: event.text,
      })),
    };
  }

  async start(actor: StaffActor, role: StaffRole, input: StartRecall): Promise<Recall> {
    const { requestKey, source, id: sourceId, reason } = input;
    const id = await this.prisma.$transaction(async (tx) => {
      const { packs, ...link } = await this.lockSource(tx, source, sourceId);
      const repeated = await tx.recall.findUnique({ where: { requestKey } });
      if (repeated) return repeated.id;
      const open = await tx.recall.findFirst({ where: { ...link, closedAt: null } });
      if (open) throw new ConflictException(`Recall ${open.number} is already open for this.`);

      const at = this.clock.now();
      const recall = await tx.recall.create({
        data: {
          ...link,
          number: newNumber('RC'),
          requestKey,
          reason,
          startedAt: at,
          startedById: actor.id,
          packs: { create: packs.map((pack) => ({ packBatchId: pack.id })) },
        },
      });
      await this.addEvent(tx, actor, recall.id, 'STARTED', reason);
      await this.record(tx, actor, recall, 'recall.started', { reason });
      for (const { id: packBatchId, batchId, number, status } of packs) {
        if (status === 'RECALLED') continue;
        await tx.packBatch.update({
          where: { id: packBatchId },
          data: { status: 'RECALLED', version: { increment: 1 } },
        });
        const why = `Recall ${recall.number}: ${reason}`;
        await addBatchEvent(tx, actor, {
          batchId,
          packBatchId,
          type: 'RECALLED',
          at,
          reason: why,
        });
        await this.audit.record(tx, {
          ...packEntry(actor, { id: packBatchId, number }, 'packs.recalled'),
          reason: why,
          before: { packStatus: status },
          after: { packStatus: 'RECALLED' },
        });
      }
      return recall.id;
    });
    return this.get(id, role);
  }

  async note(actor: StaffActor, id: string, { text }: RecallNote): Promise<void> {
    await this.change(id, (tx) => this.addEvent(tx, actor, id, 'NOTE', text));
  }

  async count(
    actor: StaffActor,
    id: string,
    packBatchId: string,
    counts: CountRecall,
  ): Promise<void> {
    await this.change(id, async (tx) => {
      const row = await tx.recallPack.findUnique({
        where: { recallId_packBatchId: { recallId: id, packBatchId } },
        include: { packBatch: true },
      });
      if (!row) throw new NotFoundException('These packs are not in this recall.');
      const { kept, destroyed, lost } = counts;
      const { number, packs } = row.packBatch;
      if (kept + destroyed + lost > packs) {
        throw new ConflictException(`Only ${packs} packs were made.`);
      }
      await tx.recallPack.update({
        where: { recallId_packBatchId: { recallId: id, packBatchId } },
        data: counts,
      });
      const text = `${number}: ${kept} kept aside, ${destroyed} destroyed, ${lost} not recovered`;
      await this.addEvent(tx, actor, id, 'COUNTED', text);
    });
  }

  /** One message for each customer, about all of their orders in this recall. */
  async message(actor: StaffActor, id: string, input: RecallMessage): Promise<void> {
    const { requestKey, title, text, includePossible, customers } = input;
    await this.change(id, async (tx, recall) => {
      if (await tx.recallEvent.findUnique({ where: { requestKey } })) return;
      const packs = await tx.recallPack.findMany({ where: { recallId: id } });
      const { orders, possibleOrders } = await findAffectedOrders(
        tx,
        packs.map((pack) => pack.packBatchId),
      );
      const people = toMessage(includePossible ? [...orders, ...possibleOrders] : orders);
      if (people.size !== customers) {
        throw new ConflictException('The affected orders have changed. Reload and check them.');
      }
      const now = this.clock.now();
      for (const [customerId, own] of people) {
        const numbers = own.map((order) => order.number).join(', ');
        const about = `${own.length === 1 ? 'Order' : 'Orders'}: ${numbers}`;
        await notify(tx, { id: own[0]!.id, customerId }, now, title, `${text}\n\n${about}`);
      }
      const summary = `Sent to ${people.size} ${people.size === 1 ? 'customer' : 'customers'}. ${title}: ${text}`;
      await this.addEvent(tx, actor, id, 'MESSAGE', summary, requestKey);
      await this.record(tx, actor, recall, 'recall.message_sent', {
        after: { customers: people.size },
      });
    });
    this.jobs.wake();
  }

  async close(actor: StaffActor, id: string, { result }: CloseRecall): Promise<void> {
    await this.change(id, async (tx, recall) => {
      const packs = await tx.recallPack.findMany({
        where: { recallId: id },
        include: { packBatch: true },
      });
      const open = packs.filter(
        (row) => row.kept + row.destroyed + row.lost !== row.packBatch.packs,
      );
      if (open.length > 0) {
        const numbers = open.map((row) => row.packBatch.number).join(', ');
        throw new ConflictException(`Count every pack first. Not complete: ${numbers}.`);
      }
      await tx.recall.update({
        where: { id },
        data: { result, closedAt: this.clock.now(), closedById: actor.id },
      });
      await this.addEvent(tx, actor, id, 'CLOSED', result);
      await this.record(tx, actor, recall, 'recall.closed', { reason: result });
    });
  }

  private async lockSource(tx: Transaction, source: StartRecall['source'], id: string) {
    if (source === 'MILK') {
      const row = await tx.milkCollection.findUnique({ where: { id }, include: { batches: true } });
      if (!row) throw new NotFoundException('Collection not found.');
      await lockFarmer(tx, row.farmerId);
      // Read again, because another batch may just have used this milk.
      const links = await tx.processingBatchMilk.findMany({ where: { collectionId: id } });
      const batchIds = links.map((link) => link.batchId);
      await lockBatches(tx, batchIds);
      const packs = await tx.packBatch.findMany({ where: { batchId: { in: batchIds } } });
      return { collectionId: id, packs };
    }
    if (source === 'BATCH') {
      await lockBatches(tx, [id]);
      const batch = await tx.processingBatch.findUnique({
        where: { id },
        include: { packs: true },
      });
      if (!batch) throw new NotFoundException('Batch not found.');
      return { batchId: id, packs: batch.packs };
    }
    const found = await tx.packBatch.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('Packs not found.');
    await lockBatches(tx, [found.batchId]);
    return { packBatchId: id, packs: [await tx.packBatch.findUniqueOrThrow({ where: { id } })] };
  }

  private async change(
    id: string,
    work: (tx: Transaction, recall: { id: string; number: string }) => Promise<void>,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM recall WHERE id = ${id} FOR UPDATE`;
      const recall = await tx.recall.findUnique({ where: { id } });
      if (!recall) throw new NotFoundException('Recall not found.');
      if (recall.closedAt) throw new ConflictException('This recall is closed.');
      await work(tx, recall);
    });
  }

  private async addEvent(
    tx: Transaction,
    actor: StaffActor,
    recallId: string,
    type: RecallEventType,
    text: string,
    requestKey?: string,
  ): Promise<void> {
    await tx.recallEvent.create({
      data: { recallId, type, text, requestKey, staffId: actor.id, at: this.clock.now() },
    });
  }

  private record(
    tx: Transaction,
    actor: StaffActor,
    { id, number }: { id: string; number: string },
    action: string,
    details: Pick<AuditEntry, 'reason' | 'after'>,
  ): Promise<void> {
    return this.audit.record(tx, {
      actorId: actor.id,
      requestId: actor.requestId,
      action,
      entityType: 'recall',
      entityId: id,
      entityLabel: number,
      ...details,
    });
  }
}

/** Only customers whose order was packed or delivered can have received something. */
function toMessage(orders: AffectedOrder[]): Map<string, AffectedOrder[]> {
  const people = new Map<string, AffectedOrder[]>();
  for (const order of orders) {
    if (order.status !== 'PACKED' && order.status !== 'DELIVERED') continue;
    people.set(order.customer.id, [...(people.get(order.customer.id) ?? []), order]);
  }
  return people;
}
