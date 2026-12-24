import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  businessDate,
  type Material,
  type MaterialInput,
  type ReceiveMaterial,
  type RecipeInput,
  type Recipes,
  type UpdateMaterial,
} from '@freshfactory/contracts';
import { AuditService, type Transaction } from '../audit/audit.service.js';
import { changedFields } from '../common/changes.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { orConflict } from '../common/unique.js';
import { PrismaService } from '../database/prisma.service.js';
import { newNumber } from '../orders/numbers.js';
import type { StaffActor } from '../quality/batch-records.js';
import { removedSelect, sumOf } from './pack-counts.js';

/** Materials other than milk, their lots, and how much of them each product needs. */
@Injectable()
export class MaterialsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async list(): Promise<{ items: Material[] }> {
    const today = businessDate(this.clock.now());
    const rows = await this.prisma.material.findMany({
      include: {
        lots: {
          include: { place: true, batches: true, changes: removedSelect },
          orderBy: [{ useBy: { sort: 'asc', nulls: 'last' } }, { receivedOn: 'asc' }],
        },
      },
      orderBy: { name: 'asc' },
    });
    return {
      items: rows.map(({ lots, ...material }) => {
        const all = lots.map((lot) => {
          const useBy = lot.useBy && fromDateColumn(lot.useBy);
          const removed = sumOf(lot.changes);
          return {
            id: lot.id,
            number: lot.number,
            supplier: lot.supplier,
            supplierLot: lot.supplierLot,
            receivedOn: fromDateColumn(lot.receivedOn),
            useBy,
            placeName: lot.place?.name ?? null,
            quantity: lot.quantity,
            removed,
            left: lot.quantity - sumOf(lot.batches) - removed,
            isExpired: useBy !== null && useBy < today,
          };
        });
        const left = all.reduce((sum, lot) => sum + (lot.isExpired ? 0 : lot.left), 0);
        return {
          ...material,
          left,
          isLow: material.active && left < material.warnBelow,
          lots: all.filter((lot) => lot.left > 0 || lot.removed > 0),
        };
      }),
    };
  }

  async create(actor: StaffActor, input: MaterialInput): Promise<void> {
    const work = this.prisma.$transaction(async (tx) => {
      const { id, name } = await tx.material.create({ data: input });
      await this.record(tx, actor, 'material.created', 'material', id, name);
    });
    await orConflict(work, 'There is already a material with this name.');
  }

  async update(actor: StaffActor, id: string, input: UpdateMaterial): Promise<void> {
    const work = this.prisma.$transaction(async (tx) => {
      const current = await tx.material.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Material not found.');
      const changes = changedFields<UpdateMaterial>(current, input);
      if (!changes) return;
      await tx.material.update({ where: { id }, data: input });
      await this.record(tx, actor, 'material.updated', 'material', id, input.name, changes);
    });
    await orConflict(work, 'There is already a material with this name.');
  }

  async receive(actor: StaffActor, materialId: string, input: ReceiveMaterial): Promise<void> {
    const { receivedOn, useBy, placeId, requestKey, ...fields } = input;
    if (receivedOn > businessDate(this.clock.now())) {
      throw new BadRequestException('This date is in the future.');
    }
    const work = this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM material WHERE id = ${materialId} FOR UPDATE`;
      if (await tx.materialLot.findUnique({ where: { requestKey } })) return;
      const material = await tx.material.findUnique({ where: { id: materialId } });
      if (!material) throw new NotFoundException('Material not found.');
      if (!material.active) throw new ConflictException('This material is not in use any more.');
      const place = placeId && (await tx.storagePlace.findUnique({ where: { id: placeId } }));
      if (placeId && (!place || !place.active)) {
        throw new ConflictException('This storage place is not in use any more.');
      }
      const lot = await tx.materialLot.create({
        data: {
          ...fields,
          requestKey,
          materialId,
          placeId,
          number: newNumber('ML'),
          receivedOn: toDateColumn(receivedOn),
          useBy: useBy && toDateColumn(useBy),
        },
      });
      const label = `${material.name}, ${lot.number}`;
      await this.record(tx, actor, 'material.received', 'material_lot', lot.id, label, {
        after: { quantity: fields.quantity, supplier: fields.supplier, useBy },
      });
    });
    await work;
  }

  // ---- Recipes ----

  async recipes(): Promise<Recipes> {
    const rows = await this.prisma.product.findMany({
      include: {
        variants: { where: { active: true }, orderBy: { size: 'asc' } },
        recipe: { include: { material: true }, orderBy: { material: { name: 'asc' } } },
      },
      orderBy: { name: 'asc' },
    });
    return {
      products: rows.map(({ id, name, unit, milkMlPerMeasure, variants, recipe }) => ({
        id,
        name,
        unit,
        milkMlPerMeasure,
        packs: variants.map((variant) => ({ id: variant.id, size: variant.size })),
        lines: recipe.map(({ materialId, variantId, quantity, material }) => ({
          materialId,
          packId: variantId,
          quantity,
          materialName: material.name,
          materialUnit: material.unit,
        })),
      })),
    };
  }

  async setRecipe(actor: StaffActor, productId: string, { lines }: RecipeInput): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM product WHERE id = ${productId} FOR NO KEY UPDATE`;
      const product = await tx.product.findUnique({
        where: { id: productId },
        include: { variants: true },
      });
      if (!product) throw new NotFoundException('Product not found.');
      const wrongPack = lines.some(
        ({ packId }) => packId !== null && !product.variants.some(({ id }) => id === packId),
      );
      if (wrongPack) throw new BadRequestException('This pack size is not of this product.');
      const materials = await tx.material.findMany({
        where: { id: { in: lines.map((line) => line.materialId) } },
      });
      if (lines.some(({ materialId }) => !materials.some(({ id }) => id === materialId))) {
        throw new BadRequestException('Choose a material from the list.');
      }
      const before = await this.describeRecipe(tx, productId);
      await tx.recipeLine.deleteMany({ where: { productId } });
      await tx.recipeLine.createMany({
        data: lines.map(({ packId, materialId, quantity }) => ({
          productId,
          variantId: packId,
          materialId,
          quantity,
        })),
      });
      const changes = changedFields(before, await this.describeRecipe(tx, productId));
      if (!changes) return;
      await this.record(tx, actor, 'recipe.set', 'product', productId, product.name, changes);
    });
  }

  /** Written so that the audit log can be read without looking anything up. */
  private async describeRecipe(tx: Transaction, productId: string): Promise<{ recipe: string[] }> {
    const rows = await tx.recipeLine.findMany({
      where: { productId },
      include: { material: true, variant: true },
    });
    const units = { ML: 'ml', G: 'g', PIECE: 'pieces' };
    return {
      recipe: rows
        .map(({ material, variant, quantity }) => {
          const each = variant ? ` for each pack of ${variant.size}` : '';
          return `${material.name} ${quantity / 1000} ${units[material.unit]}${each}`;
        })
        .sort(),
    };
  }

  private record(
    tx: Transaction,
    actor: StaffActor,
    action: string,
    entityType: string,
    entityId: string,
    entityLabel: string,
    changes: Partial<Pick<Parameters<AuditService['record']>[1], 'before' | 'after'>> = {},
  ): Promise<void> {
    return this.audit.record(tx, {
      actorId: actor.id,
      requestId: actor.requestId,
      action,
      entityType,
      entityId,
      entityLabel,
      ...changes,
    });
  }
}
