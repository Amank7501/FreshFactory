import { z } from 'zod';
import { dateSchema } from './business-time.js';
import { nameSchema } from './common.js';
import { productUnitSchema, type ProductUnit } from './money-and-units.js';
import { packStatuses } from './quality.js';
import { reasonSchema } from './staff.js';

const amount = z
  .number('Enter an amount.')
  .int('Enter a whole number.')
  .min(1, 'Enter more than 0.')
  .max(1_000_000_000, 'This amount is too high.');
const optionalText = (max: number) =>
  z.string().trim().max(max, `Use ${max} characters or fewer.`).default('');
const optionalId = z.string().min(1).nullable();

// ---- Changes to stock ----

export const stockChangeLabels = {
  DAMAGED: 'Damaged',
  EXPIRED: 'Expired',
  REJECTED: 'Rejected or unsafe',
  SAMPLE: 'Used for a test',
  LOSS: 'Lost while processing',
  MISSING: 'Missing after a count',
  OTHER: 'Other',
  PUT_BACK: 'Put back',
} as const;
export type StockChangeKind = keyof typeof stockChangeLabels;
export const stockChangeKinds = Object.keys(stockChangeLabels) as [
  StockChangeKind,
  ...StockChangeKind[],
];
/** PUT_BACK undoes an earlier mistake. Every other kind takes stock away. */
export const writeOffKinds = stockChangeKinds.filter((kind) => kind !== 'PUT_BACK');

export const stockSources = ['MILK', 'BATCH', 'PACKS', 'MATERIAL'] as const;
export type StockSource = (typeof stockSources)[number];
export const changeStockSchema = z.object({
  requestKey: z.uuid(),
  source: z.enum(stockSources),
  /** Of the collection, the processing batch, the packs or the material lot. */
  id: z.string().min(1),
  kind: z.enum(stockChangeKinds, 'Choose what happened.'),
  /** Always above zero, in packs or in the unit of the milk, product or material. */
  quantity: amount,
  reason: reasonSchema,
});
export type ChangeStock = z.infer<typeof changeStockSchema>;

export const stockRangeSchema = z
  .object({ from: dateSchema, to: dateSchema })
  .refine(({ from, to }) => from <= to, { path: ['to'], message: 'This is before the first day.' })
  .refine(({ from, to }) => Date.parse(to) - Date.parse(from) <= 92 * 86_400_000, {
    path: ['to'],
    message: 'Choose at most 92 days.',
  });
export type StockRange = z.infer<typeof stockRangeSchema>;

export const stockChangeSchema = z.object({
  id: z.string(),
  source: z.enum(stockSources),
  sourceId: z.string(),
  /** How much of it is written off now, so how much can be put back. */
  removed: z.number(),
  /** The page that shows it: a collection or a batch. Null for materials. */
  pageId: z.string().nullable(),
  number: z.string(),
  name: z.string(),
  kind: z.enum(stockChangeKinds),
  /** In the unit, also for packs. Below zero for stock that was put back. */
  quantity: z.number(),
  /** Set for packs only. */
  packs: z.number().nullable(),
  unit: productUnitSchema,
  reason: z.string(),
  by: z.string(),
  at: z.iso.datetime(),
});
export type StockChange = z.infer<typeof stockChangeSchema>;
export const stockChangesSchema = z.object({ items: z.array(stockChangeSchema) });

// ---- Packs ----

export interface PackCounts {
  /** As many as were made. */
  packs: number;
  /** Written off, less what was put back. */
  removed: number;
  /** In orders that were delivered, and in orders that were not delivered yet. */
  delivered: number;
  promised: number;
  status: string;
  useBy: string | null;
}
/** Stock is worked out from the records each time, so there is no second number that can be wrong. */
export function countPacks(counts: PackCounts, today: string) {
  const { packs, removed, delivered, promised, status, useBy } = counts;
  const inStock = packs - removed - delivered;
  const isExpired = useBy !== null && useBy < today;
  const free = status === 'RELEASED' && !isExpired ? Math.max(0, inStock - promised) : 0;
  return { inStock, promised, free, isExpired };
}

export const storagePlaceInputSchema = z.object({ name: nameSchema, active: z.boolean() });
export type StoragePlaceInput = z.infer<typeof storagePlaceInputSchema>;
export const storagePlaceSchema = storagePlaceInputSchema.extend({ id: z.string() });
export type StoragePlace = z.infer<typeof storagePlaceSchema>;
export const movePacksSchema = z.object({ placeId: optionalId });
export type MovePacks = z.infer<typeof movePacksSchema>;

export const stockSettingsSchema = z.object({
  /** Packs with this many days left, or fewer, are shown as expiring soon. */
  expiryWarningDays: z.number('Enter a whole number.').int('Enter a whole number.').min(0).max(60),
  /** How far ahead the production plan looks. */
  planDays: z.number('Enter a whole number.').int('Enter a whole number.').min(1).max(14),
});
export type StockSettings = z.infer<typeof stockSettingsSchema>;

export const packStockSchema = z.object({
  today: dateSchema,
  settings: stockSettingsSchema,
  places: z.array(storagePlaceSchema),
  packs: z.array(
    z.object({
      id: z.string(),
      batchId: z.string(),
      number: z.string(),
      code: z.string(),
      status: z.enum(packStatuses),
      packId: z.string(),
      name: z.string(),
      size: z.number(),
      unit: productUnitSchema,
      packedOn: dateSchema,
      useBy: dateSchema.nullable(),
      placeId: z.string().nullable(),
      placeName: z.string().nullable(),
      inStock: z.number(),
      promised: z.number(),
      free: z.number(),
      removed: z.number(),
      isExpired: z.boolean(),
    }),
  ),
});
export type PackStock = z.infer<typeof packStockSchema>;

// ---- Milk and product that is not packed ----

export const bulkStockSchema = z.object({
  milk: z.array(
    z.object({
      id: z.string(),
      number: z.string(),
      farmerName: z.string(),
      date: dateSchema,
      left: z.number(),
      removed: z.number(),
    }),
  ),
  batches: z.array(
    z.object({
      id: z.string(),
      number: z.string(),
      name: z.string(),
      unit: productUnitSchema,
      date: dateSchema,
      left: z.number(),
      removed: z.number(),
    }),
  ),
});
export type BulkStock = z.infer<typeof bulkStockSchema>;

// ---- Materials and recipes ----

export const materialInputSchema = z.object({
  name: nameSchema,
  unit: productUnitSchema,
  /** Zero gives no warning. */
  warnBelow: z.number('Enter an amount.').int('Enter a whole number.').min(0).max(1_000_000_000),
  active: z.boolean(),
});
export type MaterialInput = z.infer<typeof materialInputSchema>;
export const updateMaterialSchema = materialInputSchema.omit({ unit: true });
export type UpdateMaterial = z.infer<typeof updateMaterialSchema>;

export const receiveMaterialSchema = z
  .object({
    requestKey: z.uuid(),
    supplier: nameSchema,
    /** As printed by the supplier. */
    supplierLot: optionalText(100),
    receivedOn: dateSchema,
    useBy: dateSchema.nullable(),
    quantity: amount,
    placeId: optionalId,
  })
  .refine(({ receivedOn, useBy }) => useBy === null || useBy >= receivedOn, {
    path: ['useBy'],
    message: 'This is before the day it arrived.',
  });
export type ReceiveMaterial = z.infer<typeof receiveMaterialSchema>;

export const materialSchema = materialInputSchema.extend({
  id: z.string(),
  /** Usable stock only, without expired lots. */
  left: z.number(),
  isLow: z.boolean(),
  lots: z.array(
    z.object({
      id: z.string(),
      number: z.string(),
      supplier: z.string(),
      supplierLot: z.string(),
      receivedOn: dateSchema,
      useBy: dateSchema.nullable(),
      placeName: z.string().nullable(),
      quantity: z.number(),
      left: z.number(),
      removed: z.number(),
      isExpired: z.boolean(),
    }),
  ),
});
export type Material = z.infer<typeof materialSchema>;
export const materialsSchema = z.object({ items: z.array(materialSchema) });

const recipeLine = z.object({
  materialId: z.string().min(1, 'Choose a material.'),
  /** Null means for each litre, kilogram or piece of the product. Otherwise for each such pack. */
  packId: optionalId,
  /** Thousandths of the material's unit, so 0.5 g is 500. */
  quantity: amount,
});
export const recipeInputSchema = z.object({
  lines: z
    .array(recipeLine)
    .max(50)
    .refine(
      (lines) => new Set(lines.map((l) => `${l.packId} ${l.materialId}`)).size === lines.length,
      { message: 'Each material can be listed once for the product and once for each pack size.' },
    ),
});
export type RecipeInput = z.infer<typeof recipeInputSchema>;
export const recipesSchema = z.object({
  products: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      unit: productUnitSchema,
      milkMlPerMeasure: z.number().nullable(),
      packs: z.array(z.object({ id: z.string(), size: z.number() })),
      lines: z.array(
        recipeLine.extend({ materialName: z.string(), materialUnit: productUnitSchema }),
      ),
    }),
  ),
});
export type Recipes = z.infer<typeof recipesSchema>;

/** A recipe is for one litre, kilogram or piece. */
const inOneMeasure = (unit: ProductUnit) => (unit === 'PIECE' ? 1 : 1000);
/** Material for an amount of product and the packs it fills, rounded up to a whole unit. */
export function materialNeeded(
  lines: { packId: string | null; quantity: number }[],
  unit: ProductUnit,
  output: number,
  packs: Map<string, number>,
): number {
  // Whole numbers until the last step, so nothing is lost to rounding.
  const measure = inOneMeasure(unit);
  const thousandths = lines.reduce(
    (sum, { packId, quantity }) =>
      sum + quantity * (packId === null ? output : (packs.get(packId) ?? 0) * measure),
    0,
  );
  return Math.ceil(thousandths / (measure * 1000));
}

// ---- What went into a batch, and what else came out ----

export const batchInputsSchema = z.object({
  version: z.number().int(),
  materials: z
    .array(z.object({ lotId: z.string().min(1), quantity: amount }))
    .max(100)
    .refine((list) => new Set(list.map((m) => m.lotId)).size === list.length, {
      message: 'Each lot can be listed once.',
    }),
  byProducts: z
    .array(
      z.object({
        name: nameSchema,
        quantity: amount,
        unit: productUnitSchema,
        /** Such as sold, given to the farmer or thrown away. */
        outcome: optionalText(200),
      }),
    )
    .max(20),
  /** Needed when earlier entries change. */
  reason: z.preprocess((value) => value || undefined, reasonSchema.optional()),
});
export type BatchInputs = z.infer<typeof batchInputsSchema>;

// ---- Filling orders ----

const missingSchema = z.object({
  packId: z.string(),
  name: z.string(),
  size: z.number(),
  unit: productUnitSchema,
  missing: z.number(),
});
export const fillOrdersSchema = z.object({ date: dateSchema });
export type FillOrders = z.infer<typeof fillOrdersSchema>;
export const fillResultSchema = z.object({ linked: z.number(), missing: z.array(missingSchema) });
export type FillResult = z.infer<typeof fillResultSchema>;

// ---- What to make ----

interface PlanStock {
  useBy: string;
  free: number;
}
/** Uses the packs that expire first, day by day. Returns how many are missing on each day. */
export function planShortages(
  days: { date: string; needed: number }[],
  stock: PlanStock[],
): number[] {
  const left = [...stock]
    .sort((a, b) => a.useBy.localeCompare(b.useBy))
    .map((pack) => ({ ...pack }));
  return days.map(({ date, needed }) => {
    let missing = needed;
    for (const pack of left) {
      if (pack.useBy < date) continue;
      const taken = Math.min(pack.free, missing);
      pack.free -= taken;
      missing -= taken;
    }
    return missing;
  });
}

export const productionPlanSchema = z.object({
  dates: z.array(dateSchema),
  packs: z.array(
    z.object({
      packId: z.string(),
      name: z.string(),
      size: z.number(),
      unit: productUnitSchema,
      free: z.number(),
      /** Recorded but not released yet. They are not counted as free. */
      waiting: z.number(),
      days: z.array(z.object({ needed: z.number(), missing: z.number() })),
      toMake: z.number(),
    }),
  ),
  /** Products to make without a milk figure are named, never counted as zero. */
  milk: z.object({ needed: z.number(), left: z.number(), unknown: z.array(z.string()) }),
  materials: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      unit: productUnitSchema,
      needed: z.number(),
      left: z.number(),
    }),
  ),
});
export type ProductionPlan = z.infer<typeof productionPlanSchema>;

export const stockOverviewSchema = z.object({
  /** Packs that orders for today and tomorrow still need, less free stock. */
  missing: z.array(missingSchema.extend({ date: dateSchema })),
  expiredPacks: z.number(),
  expiringPacks: z.number(),
  lowMaterials: z.array(z.string()),
});
export type StockOverview = z.infer<typeof stockOverviewSchema>;
