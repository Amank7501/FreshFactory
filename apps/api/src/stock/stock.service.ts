import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  addDays,
  businessDate,
  businessInstant,
  countPacks,
  formatQuantity,
  type BulkStock,
  type ChangeStock,
  type MovePacks,
  type PackStock,
  type ProductUnit,
  type StockChange,
  type StockRange,
  type StoragePlace,
  type StoragePlaceInput,
} from '@freshfactory/contracts';
import { AuditService, type Transaction } from '../audit/audit.service.js';
import { changedFields } from '../common/changes.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn } from '../common/dates.js';
import { orConflict } from '../common/unique.js';
import { PrismaService } from '../database/prisma.service.js';
import { lockFarmer } from '../farmers/lock-farmer.js';
import { lockBatches, packEntry, type StaffActor } from '../quality/batch-records.js';
import { SettingsService } from '../settings/settings.service.js';
import { packCountInclude, removedSelect, sumOf, toPackCounts } from './pack-counts.js';

/** What a stock change belongs to, and how much of it is left. */
interface Source {
  link: { collectionId?: string; batchId?: string; packBatchId?: string; lotId?: string };
  entityType: string;
  number: string;
  left: number;
  removed: number;
  /** Null counts packs. */
  unit: ProductUnit | null;
}

/** What is in stock, worked out from what was made, used, delivered and written off. */
@Injectable()
export class StockService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /** Recalled packs are counted in their recall instead. */
  async packs(): Promise<PackStock> {
    const today = businessDate(this.clock.now());
    const rows = await this.prisma.packBatch.findMany({
      where: { status: { not: 'RECALLED' } },
      include: { ...packCountInclude, place: true, variant: { include: { product: true } } },
      orderBy: [{ useBy: 'asc' }, { number: 'asc' }],
    });
    return {
      today,
      settings: await this.settings.getStock(),
      places: await this.places(),
      packs: rows
        .map((row) => {
          const counts = toPackCounts(row);
          return {
            id: row.id,
            batchId: row.batchId,
            number: row.number,
            code: row.code,
            status: row.status,
            packId: row.variantId,
            name: row.variant.product.name,
            size: row.variant.size,
            unit: row.variant.product.unit,
            packedOn: fromDateColumn(row.packedOn),
            useBy: counts.useBy,
            placeId: row.placeId,
            placeName: row.place?.name ?? null,
            removed: counts.removed,
            ...countPacks(counts, today),
          };
        })
        .filter(({ inStock }) => inStock > 0),
    };
  }

  /** Accepted milk that is not used up, and product that is not packed. */
  async bulk(): Promise<BulkStock> {
    const [milk, batches] = await Promise.all([
      this.prisma.milkCollection.findMany({
        where: { status: 'ACCEPTED', recalls: { none: {} } },
        include: {
          farmer: { select: { name: true } },
          batches: true,
          changes: removedSelect,
        },
        orderBy: [{ date: 'desc' }, { number: 'asc' }],
      }),
      this.prisma.processingBatch.findMany({
        where: { output: { not: null } },
        include: {
          product: true,
          packs: { include: { variant: true } },
          changes: removedSelect,
        },
        orderBy: [{ date: 'desc' }, { number: 'asc' }],
      }),
    ]);
    return {
      milk: milk
        .map((row) => {
          const removed = sumOf(row.changes);
          const used = row.batches.reduce((sum, link) => sum + link.quantityMl, 0);
          return {
            id: row.id,
            number: row.number,
            farmerName: row.farmer.name,
            date: fromDateColumn(row.date),
            removed,
            left: row.quantityMl - used - removed,
          };
        })
        .filter(({ left }) => left > 0),
      batches: batches
        .map((row) => {
          const removed = sumOf(row.changes);
          const packed = row.packs.reduce((sum, pack) => sum + pack.packs * pack.variant.size, 0);
          return {
            id: row.id,
            number: row.number,
            name: row.product.name,
            unit: row.product.unit,
            date: fromDateColumn(row.date),
            removed,
            left: row.output! - packed - removed,
          };
        })
        .filter(({ left }) => left > 0),
    };
  }

  async changes({ from, to }: StockRange): Promise<{ items: StockChange[] }> {
    const variant = { include: { product: true } };
    const rows = await this.prisma.stockChange.findMany({
      where: { at: { gte: businessInstant(from, 0), lt: businessInstant(addDays(to, 1), 0) } },
      include: {
        staff: { select: { name: true } },
        collection: { select: { number: true, changes: removedSelect } },
        batch: { include: { product: true, changes: removedSelect } },
        packBatch: { include: { variant, changes: removedSelect } },
        lot: { include: { material: true, changes: removedSelect } },
      },
      orderBy: { id: 'desc' },
    });
    return {
      items: rows.map(({ collection, batch, packBatch, lot, ...row }) => {
        const item = (packBatch ?? batch ?? lot ?? collection)!;
        const shared = {
          id: String(row.id),
          sourceId: (row.packBatchId ?? row.batchId ?? row.lotId ?? row.collectionId)!,
          removed: sumOf(item.changes),
          kind: row.kind,
          reason: row.reason,
          by: row.staff.name,
          at: row.at.toISOString(),
          quantity: row.quantity,
          packs: null,
        };
        if (packBatch) {
          const { size, product } = packBatch.variant;
          return {
            ...shared,
            source: 'PACKS' as const,
            pageId: packBatch.batchId,
            number: packBatch.number,
            name: `${product.name}, ${formatQuantity(size, product.unit)}`,
            packs: row.quantity,
            quantity: row.quantity * size,
            unit: product.unit,
          };
        }
        if (batch) {
          const { number, product } = batch;
          const { name, unit } = product;
          return { ...shared, source: 'BATCH' as const, pageId: batch.id, number, name, unit };
        }
        if (lot) {
          const { number, material } = lot;
          const { name, unit } = material;
          return { ...shared, source: 'MATERIAL' as const, pageId: null, number, name, unit };
        }
        return {
          ...shared,
          source: 'MILK' as const,
          pageId: row.collectionId,
          number: collection!.number,
          name: 'Milk',
          unit: 'ML' as const,
        };
      }),
    };
  }

  async change(actor: StaffActor, input: ChangeStock): Promise<void> {
    const { requestKey, kind, quantity, reason } = input;
    const isBack = kind === 'PUT_BACK';
    await this.prisma.$transaction(async (tx) => {
      // The lock comes first, so a repeated request sees what the first one saved.
      const source = await this.lockSource(tx, input);
      if (await tx.stockChange.findUnique({ where: { requestKey } })) return;
      const { link, entityType, number, left, removed, unit } = source;
      const show = (amount: number) => (unit ? formatQuantity(amount, unit) : `${amount} packs`);
      if (isBack && quantity > removed) {
        throw new ConflictException(`Only ${show(Math.max(0, removed))} were written off.`);
      }
      if (!isBack && quantity > left) {
        const hint = unit ? '' : ' Packs in orders must be taken out of the orders first.';
        throw new ConflictException(`Only ${show(Math.max(0, left))} can be written off.${hint}`);
      }
      await tx.stockChange.create({
        data: {
          ...link,
          requestKey,
          kind,
          reason,
          quantity: isBack ? -quantity : quantity,
          staffId: actor.id,
          at: this.clock.now(),
        },
      });
      await this.audit.record(tx, {
        actorId: actor.id,
        requestId: actor.requestId,
        action: isBack ? 'stock.put_back' : 'stock.written_off',
        entityType,
        entityId: input.id,
        entityLabel: number,
        reason,
        after: { amount: show(quantity), ...(!isBack && { stockChange: kind }) },
      });
    });
  }

  /** Uses the same locks, in the same order, as everything else that uses this stock. */
  private async lockSource(
    tx: Transaction,
    { source, id }: Pick<ChangeStock, 'source' | 'id'>,
  ): Promise<Source> {
    if (source === 'MILK') {
      const found = await tx.milkCollection.findUnique({ where: { id } });
      if (!found) throw new NotFoundException('Collection not found.');
      await lockFarmer(tx, found.farmerId);
      const row = await tx.milkCollection.findUniqueOrThrow({
        where: { id },
        include: { batches: true, changes: removedSelect },
      });
      if (row.status !== 'ACCEPTED') {
        throw new ConflictException('Only accepted milk is counted as stock.');
      }
      const removed = sumOf(row.changes);
      const used = row.batches.reduce((sum, link) => sum + link.quantityMl, 0);
      return {
        link: { collectionId: id },
        entityType: 'milk_collection',
        number: row.number,
        left: row.quantityMl - used - removed,
        removed,
        unit: 'ML',
      };
    }
    if (source === 'BATCH') {
      await lockBatches(tx, [id]);
      const row = await tx.processingBatch.findUnique({
        where: { id },
        include: {
          product: true,
          packs: { include: { variant: true } },
          changes: removedSelect,
        },
      });
      if (!row) throw new NotFoundException('Batch not found.');
      const removed = sumOf(row.changes);
      const packed = row.packs.reduce((sum, pack) => sum + pack.packs * pack.variant.size, 0);
      return {
        link: { batchId: id },
        entityType: 'processing_batch',
        number: row.number,
        left: (row.output ?? 0) - packed - removed,
        removed,
        unit: row.product.unit,
      };
    }
    if (source === 'PACKS') {
      const row = await this.lockPack(tx, id);
      if (row.status === 'RECALLED') {
        throw new ConflictException('Recalled packs are counted in their recall.');
      }
      const { packs, removed, delivered, promised } = toPackCounts(row);
      return {
        link: { packBatchId: id },
        entityType: 'pack_batch',
        number: row.number,
        left: packs - removed - delivered - promised,
        removed,
        unit: null,
      };
    }
    await tx.$queryRaw`SELECT id FROM material_lot WHERE id = ${id} FOR UPDATE`;
    const row = await tx.materialLot.findUnique({
      where: { id },
      include: { material: true, batches: true, changes: removedSelect },
    });
    if (!row) throw new NotFoundException('Material not found.');
    const removed = sumOf(row.changes);
    return {
      link: { lotId: id },
      entityType: 'material_lot',
      number: row.number,
      left: row.quantity - sumOf(row.batches) - removed,
      removed,
      unit: row.material.unit,
    };
  }

  private async lockPack(tx: Transaction, id: string) {
    const found = await tx.packBatch.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('Packs not found.');
    await lockBatches(tx, [found.batchId]);
    await tx.$queryRaw`SELECT id FROM pack_batch WHERE id = ${id} FOR UPDATE`;
    return tx.packBatch.findUniqueOrThrow({ where: { id }, include: packCountInclude });
  }

  // ---- Places ----

  private places(): Promise<StoragePlace[]> {
    return this.prisma.storagePlace.findMany({ orderBy: { name: 'asc' } });
  }

  async savePlace(actor: StaffActor, id: string | null, input: StoragePlaceInput): Promise<void> {
    const work = this.prisma.$transaction(async (tx) => {
      const current = id && (await tx.storagePlace.findUnique({ where: { id } }));
      if (id && !current) throw new NotFoundException('Storage place not found.');
      const changes = current ? changedFields<StoragePlaceInput>(current, input) : null;
      if (current && !changes) return;
      const row = current
        ? await tx.storagePlace.update({ where: { id: current.id }, data: input })
        : await tx.storagePlace.create({ data: input });
      await this.audit.record(tx, {
        actorId: actor.id,
        requestId: actor.requestId,
        action: current ? 'storage_place.updated' : 'storage_place.created',
        entityType: 'storage_place',
        entityId: row.id,
        entityLabel: row.name,
        ...changes,
      });
    });
    await orConflict(work, 'There is already a storage place with this name.');
  }

  async movePacks(actor: StaffActor, id: string, { placeId }: MovePacks): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const row = await this.lockPack(tx, id);
      if (row.placeId === placeId) return;
      const place = placeId && (await tx.storagePlace.findUnique({ where: { id: placeId } }));
      if (placeId && !place) throw new NotFoundException('Storage place not found.');
      if (place && !place.active) {
        throw new ConflictException('This storage place is not in use any more.');
      }
      const before =
        row.placeId && (await tx.storagePlace.findUnique({ where: { id: row.placeId } }));
      await tx.packBatch.update({ where: { id }, data: { placeId } });
      await this.audit.record(tx, {
        ...packEntry(actor, row, 'packs.moved'),
        before: { storagePlace: before ? before.name : null },
        after: { storagePlace: place ? place.name : null },
      });
    });
  }
}
