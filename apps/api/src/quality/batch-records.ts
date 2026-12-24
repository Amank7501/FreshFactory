import { NotFoundException } from '@nestjs/common';
import type { QualityResult, QualityTest } from '@freshfactory/contracts';
import type { AuditEntry, AuditService, Transaction } from '../audit/audit.service.js';
import type { BatchEventType, Prisma } from '../generated/prisma/client.js';
import type { Actor } from '../staff/staff.service.js';

export type StaffActor = Actor & { id: string };

/** Changes to one batch and its packs happen one after another. Lock farmers before batches. */
export async function lockBatches(tx: Transaction, ids: string[]): Promise<void> {
  await tx.$queryRaw`
    SELECT id FROM processing_batch WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`;
}

export async function lockBatch(tx: Transaction, id: string) {
  await lockBatches(tx, [id]);
  const batch = await tx.processingBatch.findUnique({ where: { id }, include: { milk: true } });
  if (!batch) throw new NotFoundException('Batch not found.');
  return batch;
}

export interface BatchChange {
  batchId: string;
  packBatchId?: string;
  type: BatchEventType;
  at: Date;
  reason?: string;
  before?: Prisma.InputJsonObject;
  after?: Prisma.InputJsonObject;
}
export async function addBatchEvent(
  tx: Transaction,
  actor: StaffActor,
  change: BatchChange,
): Promise<void> {
  await tx.batchEvent.create({ data: { ...change, staffId: actor.id } });
}

/** Released packs go on hold when something they depend on changes. Lock their batches first. */
export async function holdPacks(
  tx: Transaction,
  audit: AuditService,
  actor: StaffActor,
  where: Prisma.PackBatchWhereInput,
  at: Date,
  reason: string,
): Promise<void> {
  const packs = await tx.packBatch.findMany({
    where: { ...where, status: 'RELEASED' },
    orderBy: { id: 'asc' },
  });
  for (const { id, batchId, number } of packs) {
    await tx.packBatch.update({
      where: { id },
      data: { status: 'HELD', version: { increment: 1 } },
    });
    await addBatchEvent(tx, actor, { batchId, packBatchId: id, type: 'HELD', at, reason });
    await audit.record(tx, {
      ...packEntry(actor, { id, number }, 'packs.held'),
      reason,
      before: { packStatus: 'RELEASED' },
      after: { packStatus: 'HELD' },
    });
  }
}

/** Call this when milk that was accepted has a problem. Lock its farmer first. */
export async function holdPacksOfMilk(
  tx: Transaction,
  audit: AuditService,
  actor: StaffActor,
  collectionId: string,
  at: Date,
  reason: string,
): Promise<void> {
  const links = await tx.processingBatchMilk.findMany({ where: { collectionId } });
  if (links.length === 0) return;
  const batchIds = links.map((link) => link.batchId);
  await lockBatches(tx, batchIds);
  await holdPacks(tx, audit, actor, { batchId: { in: batchIds } }, at, reason);
}

export const packEntry = (
  actor: StaffActor,
  { id, number }: { id: string; number: string },
  action: string,
): AuditEntry => ({
  actorId: actor.id,
  requestId: actor.requestId,
  action,
  entityType: 'pack_batch',
  entityId: id,
  entityLabel: number,
});

// ---- Tests ----

export const testInclude = {
  product: { select: { id: true, name: true } },
} satisfies Prisma.QualityTestInclude;
type TestRow = Prisma.QualityTestGetPayload<{ include: typeof testInclude }>;
export const toTest = (row: TestRow): QualityTest => ({
  id: row.id,
  name: row.name,
  stage: row.stage,
  kind: row.kind,
  unit: row.unit,
  method: row.method,
  min: row.min,
  max: row.max,
  required: row.required,
  active: row.active,
  product: row.product,
});

/** The tests in use for milk, or for batches of one product. */
export async function findTests(tx: Transaction, productId: string | null): Promise<QualityTest[]> {
  const rows = await tx.qualityTest.findMany({
    where:
      productId === null
        ? { stage: 'MILK', active: true }
        : { stage: 'BATCH', active: true, OR: [{ productId: null }, { productId }] },
    include: testInclude,
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
  return rows.map(toTest);
}

export const resultsInclude = {
  orderBy: { position: 'asc' },
  include: { recordedBy: { select: { name: true } } },
} satisfies Prisma.QualityResultFindManyArgs;
type ResultRow = Prisma.QualityResultGetPayload<typeof resultsInclude>;
export const toResult = (row: ResultRow): QualityResult => ({
  id: row.id,
  testId: row.testId,
  name: row.name,
  kind: row.kind,
  unit: row.unit,
  method: row.method,
  min: row.min,
  max: row.max,
  value: row.value,
  passed: row.passed,
  measuredAt: row.measuredAt.toISOString(),
  tester: row.tester,
  recordedBy: row.recordedBy.name,
  lab: row.lab,
  reportNumber: row.reportNumber,
  hasReport: row.fileKey !== null,
  reason: row.reason,
});
