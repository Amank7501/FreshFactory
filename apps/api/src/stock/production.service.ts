import { Inject, Injectable } from '@nestjs/common';
import {
  addDays,
  businessDate,
  countPacks,
  materialNeeded,
  milkNeeded,
  planShortages,
  type ProductionPlan,
  type StockOverview,
} from '@freshfactory/contracts';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { BatchesService } from '../quality/batches.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { MaterialsService } from './materials.service.js';
import { packCountInclude, sumOf, toPackCounts } from './pack-counts.js';

const variantInclude = {
  product: { include: { recipe: true } },
} satisfies Prisma.ProductVariantInclude;
type Variant = Prisma.ProductVariantGetPayload<{ include: typeof variantInclude }>;

/** Compares orders and plans of the coming days with the packs that are free. */
@Injectable()
export class ProductionService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(BatchesService) private readonly batches: BatchesService,
    @Inject(MaterialsService) private readonly materials: MaterialsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async plan(): Promise<ProductionPlan> {
    const { planDays } = await this.settings.getStock();
    const { bufferPercent } = await this.settings.getSubscriptions();
    const [{ dates, lines }, usable, materials] = await Promise.all([
      this.compare(planDays),
      this.batches.usableMilk(),
      this.materials.list(),
    ]);

    const products = new Map<string, { product: Variant['product']; packs: Map<string, number> }>();
    let milkMl = 0;
    const unknown = new Set<string>();
    for (const { variant, toMake } of lines) {
      if (toMake === 0) continue;
      const { product, id, size } = variant;
      const entry = products.get(product.id) ?? { product, packs: new Map() };
      entry.packs.set(id, toMake);
      products.set(product.id, entry);
      if (product.milkMlPerMeasure === null) unknown.add(product.name);
      else {
        milkMl += milkNeeded(toMake * size, product.unit, product.milkMlPerMeasure, bufferPercent);
      }
    }
    const sizes = new Map(lines.map(({ variant }) => [variant.id, variant.size]));
    const needs = new Map<string, number>();
    for (const { product, packs } of products.values()) {
      const output = [...packs].reduce((sum, [id, count]) => sum + count * sizes.get(id)!, 0);
      for (const materialId of new Set(product.recipe.map((line) => line.materialId))) {
        const recipe = product.recipe
          .filter((line) => line.materialId === materialId)
          .map((line) => ({ packId: line.variantId, quantity: line.quantity }));
        const amount = materialNeeded(recipe, product.unit, output, packs);
        needs.set(materialId, (needs.get(materialId) ?? 0) + amount);
      }
    }
    return {
      dates,
      packs: lines.map(({ variant, free, waiting, days, toMake }) => ({
        packId: variant.id,
        name: variant.product.name,
        size: variant.size,
        unit: variant.product.unit,
        free,
        waiting,
        days,
        toMake,
      })),
      milk: {
        needed: milkMl,
        left: usable.items.reduce((sum, { leftMl }) => sum + leftMl, 0),
        unknown: [...unknown].sort(),
      },
      materials: materials.items
        .filter(({ id }) => (needs.get(id) ?? 0) > 0)
        .map(({ id, name, unit, left }) => ({ id, name, unit, left, needed: needs.get(id)! })),
    };
  }

  /** For the dashboard: what is missing today and tomorrow, and what should not be forgotten. */
  async overview(): Promise<StockOverview> {
    const { expiryWarningDays } = await this.settings.getStock();
    const today = businessDate(this.clock.now());
    const soon = addDays(today, expiryWarningDays);
    const [{ dates, lines, stock }, materials] = await Promise.all([
      this.compare(2),
      this.materials.list(),
    ]);
    const left = stock.filter((pack) => pack.inStock > 0 && pack.useBy !== null);
    return {
      missing: dates.flatMap((date, index) =>
        lines.flatMap(({ variant, days }) => {
          const { missing } = days[index]!;
          if (missing === 0) return [];
          const { name, unit } = variant.product;
          return [{ date, packId: variant.id, name, unit, size: variant.size, missing }];
        }),
      ),
      expiredPacks: sumOf(left.filter((pack) => pack.isExpired).map(toQuantity)),
      expiringPacks: sumOf(
        left.filter((pack) => pack.free > 0 && pack.useBy! <= soon).map(toFreeQuantity),
      ),
      lowMaterials: materials.items.filter((item) => item.isLow).map((item) => item.name),
    };
  }

  private async compare(length: number) {
    const today = businessDate(this.clock.now());
    const dates = Array.from({ length }, (_, day) => addDays(today, day));
    const range = { gte: toDateColumn(dates[0]!), lte: toDateColumn(dates.at(-1)!) };
    const [items, planned, rows] = await Promise.all([
      this.prisma.orderItem.findMany({
        where: { order: { deliveryDate: range, status: { in: ['CONFIRMED', 'PREPARING'] } } },
        include: {
          packs: true,
          order: { select: { deliveryDate: true } },
          variant: { include: variantInclude },
        },
      }),
      this.prisma.subscriptionDelivery.findMany({
        where: { date: range, status: 'PLANNED', problem: null },
        select: {
          date: true,
          quantity: true,
          subscription: { select: { variant: { include: variantInclude } } },
        },
      }),
      this.prisma.packBatch.findMany({
        where: { status: { not: 'RECALLED' } },
        include: { ...packCountInclude, variant: { include: variantInclude } },
      }),
    ]);

    const lines = new Map<string, { variant: Variant; needed: Map<string, number> }>();
    const add = (variant: Variant, date: Date, quantity: number) => {
      const line = lines.get(variant.id) ?? { variant, needed: new Map<string, number>() };
      const day = fromDateColumn(date);
      line.needed.set(day, (line.needed.get(day) ?? 0) + quantity);
      lines.set(variant.id, line);
    };
    // Packs that are already in an order are neither needed nor free.
    for (const { variant, order, quantity, packs } of items) {
      add(variant, order.deliveryDate, quantity - sumOf(packs));
    }
    for (const { date, quantity, subscription } of planned) {
      add(subscription.variant, date, quantity);
    }

    const stock = rows.map((row) => {
      const counts = toPackCounts(row);
      return { ...row, ...counts, ...countPacks(counts, today) };
    });
    const compared = [...lines.values()].map(({ variant, needed }) => {
      const own = stock.filter((pack) => pack.variantId === variant.id);
      const days = dates.map((date) => ({ date, needed: needed.get(date) ?? 0 }));
      const usable = own.flatMap(({ useBy, free }) => (useBy && free > 0 ? [{ useBy, free }] : []));
      const missing = planShortages(days, usable);
      return {
        variant,
        free: own.reduce((sum, pack) => sum + pack.free, 0),
        waiting: own.reduce(
          (sum, pack) => sum + (pack.status === 'WAITING' && !pack.isExpired ? pack.inStock : 0),
          0,
        ),
        days: days.map((day, index) => ({ needed: day.needed, missing: missing[index]! })),
        toMake: missing.reduce((sum, count) => sum + count, 0),
      };
    });
    compared.sort(
      (a, b) =>
        a.variant.product.name.localeCompare(b.variant.product.name) ||
        a.variant.size - b.variant.size,
    );
    return { dates, lines: compared, stock };
  }
}

const toQuantity = ({ inStock }: { inStock: number }) => ({ quantity: inStock });
const toFreeQuantity = ({ free }: { free: number }) => ({ quantity: free });
