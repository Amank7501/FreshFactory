import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type StreamableFile,
} from '@nestjs/common';
import {
  businessInstant,
  isWithin,
  type AddResult,
  type MilkQuality,
} from '@freshfactory/contracts';
import { AuditService, type Transaction } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { PrismaService } from '../database/prisma.service.js';
import { lockFarmer } from '../farmers/lock-farmer.js';
import { FILE_STORAGE, type FileStorage } from '../files/file-storage.js';
import { preparePrivateFile, sendPrivateFile } from '../files/private-file.js';
import type { QualityTest } from '../generated/prisma/client.js';
import {
  findTests,
  holdPacks,
  holdPacksOfMilk,
  lockBatch,
  resultsInclude,
  toResult,
  type StaffActor,
} from './batch-records.js';

const CLOCK_DIFFERENCE_MS = 10 * 60_000;

/** What was tested: one collection or one processing batch. */
export type Tested = { collectionId: string } | { batchId: string };

/** Test results are only ever added. A repeated test keeps the earlier result beside it. */
@Injectable()
export class ResultsService {
  private readonly logger = new Logger(ResultsService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async ofMilk(collectionId: string): Promise<MilkQuality> {
    const [row, tests] = await Promise.all([
      this.prisma.milkCollection.findUnique({
        where: { id: collectionId },
        include: {
          results: resultsInclude,
          batches: { include: { batch: { select: { id: true, number: true } } } },
          recalls: { select: { id: true, number: true } },
        },
      }),
      findTests(this.prisma, null),
    ]);
    if (!row) throw new NotFoundException('Collection not found.');
    return {
      tests,
      results: row.results.map(toResult),
      batches: row.batches.map(({ batch, quantityMl }) => ({ ...batch, quantityMl })),
      recalls: row.recalls,
    };
  }

  async add(actor: StaffActor, tested: Tested, input: AddResult, file?: Buffer): Promise<void> {
    const report = file && (await preparePrivateFile(file, 'report'));
    if (report) await this.storage.save(report.fileKey, report.content);
    let isUsed = false;
    try {
      isUsed = await this.prisma.$transaction((tx) =>
        this.save(tx, actor, tested, input, report?.fileKey ?? null),
      );
    } finally {
      if (report && !isUsed) {
        await this.storage.remove(report.fileKey).catch(() => {
          this.logger.error(`Could not delete the file ${report.fileKey}`);
        });
      }
    }
  }

  async readReport(id: string): Promise<StreamableFile> {
    const row = await this.prisma.qualityResult.findUnique({ where: { id } });
    const content = row?.fileKey && (await this.storage.read(row.fileKey));
    if (!content) throw new NotFoundException('Report not found.');
    return sendPrivateFile(content, row.fileKey!.endsWith('.pdf'));
  }

  /** Returns false when this form was already saved. */
  private async save(
    tx: Transaction,
    actor: StaffActor,
    tested: Tested,
    input: AddResult,
    fileKey: string | null,
  ): Promise<boolean> {
    const { number, productId } = await this.lock(tx, tested);
    const { requestKey, testId, date, minute, tester, lab, reportNumber, reason } = input;
    if (await tx.qualityResult.findUnique({ where: { requestKey } })) return false;

    const test = await tx.qualityTest.findUnique({ where: { id: testId } });
    const isFitting =
      test?.active &&
      test.stage === (productId === null ? 'MILK' : 'BATCH') &&
      (test.productId === null || test.productId === productId);
    if (!isFitting) throw new ConflictException('This test is not in use here.');
    const measuredAt = businessInstant(date, minute);
    const now = this.clock.now();
    if (measuredAt.getTime() > now.getTime() + CLOCK_DIFFERENCE_MS) {
      throw new BadRequestException('The time of the test is in the future.');
    }
    if (!reason && (await tx.qualityResult.count({ where: { ...tested, testId } })) > 0) {
      throw new BadRequestException('This test was already done. Give a short reason.');
    }

    const { value, passed } = judge(test, input);
    const { name, kind, unit, method, min, max } = test;
    const copy = { name, kind, unit, method, min, max };
    await tx.qualityResult.create({
      data: {
        ...copy,
        ...tested,
        requestKey,
        testId,
        value,
        passed,
        measuredAt,
        tester,
        lab,
        reportNumber,
        fileKey,
        reason,
        recordedById: actor.id,
        recordedAt: now,
      },
    });
    const isMilk = 'collectionId' in tested;
    await this.audit.record(tx, {
      actorId: actor.id,
      requestId: actor.requestId,
      action: 'quality.result_added',
      entityType: isMilk ? 'milk_collection' : 'processing_batch',
      entityId: isMilk ? tested.collectionId : tested.batchId,
      entityLabel: number,
      reason,
      after: { test: name, passed },
    });
    if (!passed) {
      const why = `Test failed: ${name}${isMilk ? ` (${number})` : ''}`;
      if (isMilk) await holdPacksOfMilk(tx, this.audit, actor, tested.collectionId, now, why);
      else await holdPacks(tx, this.audit, actor, tested, now, why);
    }
    return true;
  }

  private async lock(
    tx: Transaction,
    tested: Tested,
  ): Promise<{ number: string; productId: string | null }> {
    if ('batchId' in tested) return lockBatch(tx, tested.batchId);
    const row = await tx.milkCollection.findUnique({ where: { id: tested.collectionId } });
    if (!row) throw new NotFoundException('Collection not found.');
    await lockFarmer(tx, row.farmerId);
    return { number: row.number, productId: null };
  }
}

function judge(
  test: QualityTest,
  { value, passed }: AddResult,
): { value: number | null; passed: boolean } {
  if (test.kind === 'NUMBER') {
    if (value === null) throw new BadRequestException('Enter the result.');
    return { value, passed: isWithin(test, value) };
  }
  if (passed === null) throw new BadRequestException('Choose whether it passed.');
  return { value: null, passed };
}
