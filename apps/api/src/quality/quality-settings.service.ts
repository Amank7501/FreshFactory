import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  CreateTest,
  Processor,
  ProcessorInput,
  ProcessRule,
  QualitySettings,
  UpdateTest,
} from '@freshfactory/contracts';
import { AuditService, type AuditEntry, type Transaction } from '../audit/audit.service.js';
import { changedFields } from '../common/changes.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { PrismaService } from '../database/prisma.service.js';
import type {
  ProcessRule as RuleRow,
  Processor as ProcessorRow,
} from '../generated/prisma/client.js';
import type { Actor } from '../staff/staff.service.js';
import { testInclude, toTest } from './batch-records.js';

/** The audit log says that these changed, without their values. */
const PRIVATE_FIELDS = ['contactName', 'phone'];

export const toProcessor = ({ licenceExpiresOn, ...row }: ProcessorRow): Processor => ({
  ...row,
  licenceExpiresOn: fromDateColumn(licenceExpiresOn),
});
export const toRule = (row: RuleRow): ProcessRule => ({
  minHeatTemperature: row.minHeatTemperature,
  minHoldSeconds: row.minHoldSeconds,
  maxCoolTemperature: row.maxCoolTemperature,
  shelfLifeDays: row.shelfLifeDays,
});

/** Tests, processors and product rules. None has a default, because they decide what is safe. */
@Injectable()
export class QualitySettingsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async get(): Promise<QualitySettings> {
    const [tests, processors, products] = await Promise.all([
      this.prisma.qualityTest.findMany({
        include: testInclude,
        orderBy: [{ stage: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.processor.findMany({ orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
      this.prisma.product.findMany({
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        include: { processRule: true, variants: { orderBy: { size: 'asc' } } },
      }),
    ]);
    return {
      tests: tests.map(toTest),
      processors: processors.map(toProcessor),
      products: products.map(({ id, name, unit, processRule, variants }) => ({
        id,
        name,
        unit,
        rule: processRule && toRule(processRule),
        packs: variants.map(({ id, size, sku }) => ({ id, size, sku })),
      })),
    };
  }

  async createTest(actor: Actor, input: CreateTest): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      if (input.productId) await this.checkProduct(tx, input.productId);
      const { id } = await tx.qualityTest.create({ data: input });
      const { name, stage, kind, unit, method, min, max, required } = input;
      const after = { stage, kind, unit, method, min, max, required };
      await this.record(tx, actor, 'quality.test_created', 'quality_test', id, name, { after });
    });
  }

  async updateTest(actor: Actor, id: string, input: UpdateTest): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM quality_test WHERE id = ${id} FOR UPDATE`;
      const row = await tx.qualityTest.findUnique({ where: { id } });
      if (!row) throw new NotFoundException('Test not found.');
      const isNumber = row.kind === 'NUMBER';
      if (isNumber !== (input.min !== null || input.max !== null)) {
        throw new BadRequestException(
          isNumber ? 'Enter at least one limit.' : 'This kind of test has no limits.',
        );
      }
      const { name, method, min, max, required, active } = row;
      const changes = changedFields({ name, method, min, max, required, active }, input);
      if (!changes) return;
      await tx.qualityTest.update({ where: { id }, data: input });
      await this.record(tx, actor, 'quality.test_updated', 'quality_test', id, name, changes);
    });
  }

  async createProcessor(actor: Actor, input: ProcessorInput): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { id } = await tx.processor.create({ data: toColumns(input) });
      await this.record(tx, actor, 'processor.created', 'processor', id, input.name);
    });
  }

  async updateProcessor(actor: Actor, id: string, input: ProcessorInput): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM processor WHERE id = ${id} FOR UPDATE`;
      const row = await tx.processor.findUnique({ where: { id } });
      if (!row) throw new NotFoundException('Processor not found.');
      const changes = changedFields<ProcessorInput>(toProcessor(row), input);
      if (!changes) return;
      await tx.processor.update({ where: { id }, data: toColumns(input) });
      const before = { ...changes.before };
      const after = { ...changes.after };
      for (const field of PRIVATE_FIELDS) {
        if (!(field in after)) continue;
        delete before[field];
        after[field] = 'changed';
      }
      await this.record(tx, actor, 'processor.updated', 'processor', id, row.name, {
        before,
        after,
      });
    });
  }

  async setRule(actor: Actor, productId: string, rule: ProcessRule): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { name, processRule } = await this.checkProduct(tx, productId);
      const changes = processRule
        ? changedFields(toRule(processRule), rule)
        : { after: { ...rule } };
      if (!changes) return;
      await tx.processRule.upsert({
        where: { productId },
        create: { productId, ...rule },
        update: rule,
      });
      await this.record(tx, actor, 'quality.rule_set', 'product', productId, name, changes);
    });
  }

  private async checkProduct(tx: Transaction, id: string) {
    await tx.$queryRaw`SELECT id FROM product WHERE id = ${id} FOR UPDATE`;
    const product = await tx.product.findUnique({ where: { id }, include: { processRule: true } });
    if (!product) throw new NotFoundException('Product not found.');
    return product;
  }

  private record(
    tx: Transaction,
    actor: Actor,
    action: string,
    entityType: string,
    entityId: string,
    entityLabel: string,
    changes: Pick<AuditEntry, 'before' | 'after'> = {},
  ): Promise<void> {
    const { id: actorId, requestId } = actor;
    return this.audit.record(tx, {
      actorId,
      requestId,
      action,
      entityType,
      entityId,
      entityLabel,
      ...changes,
    });
  }
}

const toColumns = (input: ProcessorInput) => ({
  ...input,
  licenceExpiresOn: toDateColumn(input.licenceExpiresOn),
});
