import { z } from 'zod';
import { addDays, dateSchema, formatFullDate } from './business-time.js';
import { nameSchema, phoneSchema } from './common.js';
import { collectionStatuses, formatTemperature, parseDecimal } from './farmers.js';
import { orderStatusSchema } from './orders.js';
import { productUnitSchema } from './money-and-units.js';
import { reasonSchema } from './staff.js';

// Test results are whole thousandths of the test's own unit, so 4.25 is 4250.
const MEASURE_PLACES = 3;

/** Reads a test result or limit. Unlike other numbers, it may be below zero. */
export function parseMeasure(text: string): number {
  const isNegative = text.trim().startsWith('-');
  const value = parseDecimal(text.trim().replace(/^-/, ''), MEASURE_PLACES);
  return isNegative ? -value : value;
}
export const formatMeasure = (value: number, unit: string) => `${value / 1000} ${unit}`.trim();

const text = (max: number, message: string) =>
  z.string().trim().min(1, message).max(max, `Use ${max} characters or fewer.`);
const optionalText = (max: number) =>
  z.string().trim().max(max, `Use ${max} characters or fewer.`).default('');
const optionalReason = z.preprocess((value) => value || undefined, reasonSchema.optional());
const measure = z
  .number('Enter a number such as 4.2.')
  .int()
  .min(-1_000_000_000)
  .max(1_000_000_000, 'This number is too high.');
const minute = z.number('Enter a time.').int().min(0).max(1439);
const version = z.number().int();
const cursor = z.uuid().optional();
const emptyToUndefined = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

// ---- Quality tests ----

export const testStageLabels = { MILK: 'Collected milk', BATCH: 'Finished batch' } as const;
export type TestStage = keyof typeof testStageLabels;
export const testStages = Object.keys(testStageLabels) as [TestStage, ...TestStage[]];
export const testKindLabels = { NUMBER: 'A number', PASS_FAIL: 'Passed or failed' } as const;
export type TestKind = keyof typeof testKindLabels;
export const testKinds = Object.keys(testKindLabels) as [TestKind, ...TestKind[]];

const testFields = {
  name: nameSchema,
  method: text(200, 'Enter how it is measured.'),
  min: measure.nullable(),
  max: measure.nullable(),
  required: z.boolean(),
  active: z.boolean(),
};
const checkLimits = (
  { min, max }: { min: number | null; max: number | null },
  ctx: z.RefinementCtx,
) => {
  if (min !== null && max !== null && min > max) {
    ctx.addIssue({ code: 'custom', path: ['max'], message: 'This is below the lowest.' });
  }
};
export const createTestSchema = z
  .object({
    ...testFields,
    stage: z.enum(testStages),
    kind: z.enum(testKinds),
    unit: optionalText(30),
    /** Only for finished batches. Null means every product. */
    productId: z.string().min(1).nullable(),
  })
  .superRefine((v, ctx) => {
    checkLimits(v, ctx);
    if (v.kind === 'NUMBER' && v.min === null && v.max === null) {
      ctx.addIssue({ code: 'custom', path: ['max'], message: 'Enter at least one limit.' });
    }
    if (v.kind === 'PASS_FAIL' && (v.min !== null || v.max !== null)) {
      ctx.addIssue({ code: 'custom', path: ['max'], message: 'This kind has no limits.' });
    }
    if (v.stage === 'MILK' && v.productId !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['productId'],
        message: 'Milk tests are for all milk.',
      });
    }
  });
export type CreateTest = z.infer<typeof createTestSchema>;
/** The kind, unit, stage and product stay, so old results keep their meaning. */
export const updateTestSchema = z.object(testFields).superRefine(checkLimits);
export type UpdateTest = z.infer<typeof updateTestSchema>;

export const qualityTestSchema = z.object({
  id: z.string(),
  name: z.string(),
  stage: z.enum(testStages),
  kind: z.enum(testKinds),
  unit: z.string(),
  method: z.string(),
  min: z.number().nullable(),
  max: z.number().nullable(),
  required: z.boolean(),
  active: z.boolean(),
  product: z.object({ id: z.string(), name: z.string() }).nullable(),
});
export type QualityTest = z.infer<typeof qualityTestSchema>;

type Limits = Pick<QualityTest, 'min' | 'max'>;
export const isWithin = ({ min, max }: Limits, value: number): boolean =>
  (min === null || value >= min) && (max === null || value <= max);
export function formatLimits({ min, max, unit }: Limits & { unit: string }): string {
  if (min !== null && max !== null) return `${min / 1000} to ${formatMeasure(max, unit)}`;
  if (min !== null) return `at least ${formatMeasure(min, unit)}`;
  return max === null ? '' : `at most ${formatMeasure(max, unit)}`;
}

// Results can arrive with a file, where every field is text.
const formNumber = (value: unknown) =>
  value === '' || value === undefined || value === null ? null : Number(value);
export const addResultSchema = z.object({
  /** Made once per form, so pressing the button twice cannot record it twice. */
  requestKey: z.uuid(),
  testId: z.string().min(1, 'Choose a test.'),
  /** For a test with a number. */
  value: z.preprocess(formNumber, measure.nullable()),
  /** For a test that is passed or failed. */
  passed: z.preprocess(
    (value) => (value === '' || value === undefined || value === null ? null : String(value)),
    z.stringbool().nullable(),
  ),
  date: dateSchema,
  minute: z.preprocess(formNumber, minute),
  tester: text(100, 'Enter who did the test.'),
  lab: optionalText(100),
  reportNumber: optionalText(100),
  /** Needed when this test was already done. */
  reason: optionalReason,
});
export type AddResult = z.infer<typeof addResultSchema>;

export const qualityResultSchema = z.object({
  id: z.string(),
  testId: z.string(),
  name: z.string(),
  kind: z.enum(testKinds),
  unit: z.string(),
  method: z.string(),
  /** The limits when it was recorded. */
  min: z.number().nullable(),
  max: z.number().nullable(),
  value: z.number().nullable(),
  passed: z.boolean(),
  measuredAt: z.iso.datetime(),
  tester: z.string(),
  recordedBy: z.string(),
  lab: z.string(),
  reportNumber: z.string(),
  hasReport: z.boolean(),
  reason: z.string().nullable(),
});
export type QualityResult = z.infer<typeof qualityResultSchema>;

/** The extra tests of one collection, and the batches that used its milk. */
export const milkQualitySchema = z.object({
  tests: z.array(qualityTestSchema),
  results: z.array(qualityResultSchema),
  batches: z.array(z.object({ id: z.string(), number: z.string(), quantityMl: z.number() })),
  recalls: z.array(z.object({ id: z.string(), number: z.string() })),
});
export type MilkQuality = z.infer<typeof milkQualitySchema>;

type TestToCheck = Pick<QualityTest, 'id' | 'name' | 'kind' | 'min' | 'max'>;
type ResultToCheck = Pick<QualityResult, 'testId' | 'name' | 'value' | 'passed'>;

/**
 * Compares results, oldest first, with the tests that must be passed. The newest result of each test
 * counts, and it must also be inside today's limits.
 */
export function testProblems(required: TestToCheck[], results: ResultToCheck[]): string[] {
  const latest = new Map(results.map((result) => [result.testId, result]));
  const missing = required
    .filter(({ id }) => !latest.has(id))
    .map(({ name }) => `${name} is not tested yet.`);
  const failed = [...latest.values()]
    .filter((result) => {
      const test = required.find(({ id }) => id === result.testId);
      const isOutside = test && result.value !== null && !isWithin(test, result.value);
      return !result.passed || isOutside;
    })
    .map(({ name }) => `${name} failed.`);
  return [...missing, ...failed];
}

// ---- Processors ----

export const processorInputSchema = z.object({
  name: nameSchema,
  address: text(300, 'Enter the address.'),
  licenceNumber: text(50, 'Enter the licence number.'),
  licenceExpiresOn: dateSchema,
  contactName: nameSchema,
  phone: phoneSchema,
  active: z.boolean(),
});
export type ProcessorInput = z.infer<typeof processorInputSchema>;
export const processorSchema = z.object({
  id: z.string(),
  name: z.string(),
  address: z.string(),
  licenceNumber: z.string(),
  licenceExpiresOn: dateSchema,
  contactName: z.string(),
  phone: z.string(),
  active: z.boolean(),
});
export type Processor = z.infer<typeof processorSchema>;

// ---- Rules for each product ----

const heat = z
  .number('Enter a temperature such as 72.5.')
  .int()
  .min(0)
  .max(2000, 'Enter 200 or less.');
const wholeNumber = (max: number) =>
  z
    .number('Enter a whole number.')
    .int('Enter a whole number.')
    .min(1, 'Enter 1 or more.')
    .max(max, 'This is too high.');
/** Temperatures are tenths of a degree. */
export const processRuleSchema = z.object({
  minHeatTemperature: heat,
  minHoldSeconds: wholeNumber(86_400),
  maxCoolTemperature: heat,
  /** Days from the packing date to the use-by date. */
  shelfLifeDays: wholeNumber(1000),
});
export type ProcessRule = z.infer<typeof processRuleSchema>;

export const qualitySettingsSchema = z.object({
  tests: z.array(qualityTestSchema),
  processors: z.array(processorSchema),
  products: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      unit: productUnitSchema,
      /** Null until someone sets it. Batches cannot be released before that. */
      rule: processRuleSchema.nullable(),
      packs: z.array(z.object({ id: z.string(), size: z.number(), sku: z.string() })),
    }),
  ),
});
export type QualitySettings = z.infer<typeof qualitySettingsSchema>;

// ---- Release ----

export const packStatusLabels = {
  WAITING: 'Waiting for release',
  RELEASED: 'Released',
  HELD: 'On hold',
  REJECTED: 'Rejected',
  RECALLED: 'Recalled',
} as const;
export type PackStatus = keyof typeof packStatusLabels;
export const packStatuses = Object.keys(packStatusLabels) as [PackStatus, ...PackStatus[]];

export const lastUseBy = (
  packedOn: string,
  { shelfLifeDays }: Pick<ProcessRule, 'shelfLifeDays'>,
) => addDays(packedOn, shelfLifeDays);

export interface ReleaseFacts {
  today: string;
  milk: {
    number: string;
    status: string;
    /** Used by every batch together, compared with what was collected. */
    usedMl: number;
    quantityMl: number;
    /** From milk tests. Missing ones do not count, because the milk was accepted without them. */
    failedTests: string[];
  }[];
  process: {
    date: string;
    heatTemperature: number | null;
    holdSeconds: number | null;
    coolTemperature: number | null;
  };
  licenceExpiresOn: string;
  rule: ProcessRule | null;
  testProblems: string[];
  packedOn: string;
  useBy: string | null;
  /** Numbers of recalls of this batch or its milk, open or closed. */
  recalls: string[];
}
export const releaseCheckSchema = z.object({ name: z.string(), problems: z.array(z.string()) });
export type ReleaseCheck = z.infer<typeof releaseCheckSchema>;

/** Everything that must be in order before packs are released. No problems means that they may be. */
export function releaseChecks(facts: ReleaseFacts): ReleaseCheck[] {
  const { milk, process, rule, packedOn, useBy, recalls, today } = facts;
  const noRule = 'An Owner/Admin has not set the rules for this product yet.';
  return [
    {
      name: 'Milk',
      problems: [
        ...(milk.length === 0 ? ['No milk is linked.'] : []),
        ...milk.flatMap(({ number, status, usedMl, quantityMl, failedTests }) => [
          ...(status === 'ACCEPTED' ? [] : [`${number} is not accepted.`]),
          ...(usedMl > quantityMl ? [`More of ${number} is used than was collected.`] : []),
          ...failedTests.map((problem) => `${number}: ${problem}`),
        ]),
      ],
    },
    {
      name: 'Processor licence',
      problems:
        facts.licenceExpiresOn < process.date ? ['It had expired on the processing date.'] : [],
    },
    { name: 'Heating and cooling', problems: rule ? processProblems(process, rule) : [noRule] },
    { name: 'Tests', problems: facts.testProblems },
    {
      name: 'Use-by date',
      problems: rule ? useByProblems(packedOn, useBy, rule, today) : [noRule],
    },
    { name: 'Recalls', problems: recalls.map((number) => `It is part of recall ${number}.`) },
  ];
}

function processProblems(process: ReleaseFacts['process'], rule: ProcessRule): string[] {
  const { heatTemperature, holdSeconds, coolTemperature } = process;
  const problems: string[] = [];
  if (heatTemperature === null) problems.push('The heating temperature is missing.');
  else if (heatTemperature < rule.minHeatTemperature) {
    problems.push(
      `It was heated to ${formatTemperature(heatTemperature)}. The lowest allowed is ${formatTemperature(rule.minHeatTemperature)}.`,
    );
  }
  if (holdSeconds === null) problems.push('The heating time is missing.');
  else if (holdSeconds < rule.minHoldSeconds) {
    problems.push(
      `It was heated for ${holdSeconds} seconds. The shortest allowed is ${rule.minHoldSeconds}.`,
    );
  }
  if (coolTemperature === null) problems.push('The cooling temperature is missing.');
  else if (coolTemperature > rule.maxCoolTemperature) {
    problems.push(
      `It was cooled to ${formatTemperature(coolTemperature)}. The highest allowed is ${formatTemperature(rule.maxCoolTemperature)}.`,
    );
  }
  return problems;
}

function useByProblems(
  packedOn: string,
  useBy: string | null,
  rule: ProcessRule,
  today: string,
): string[] {
  if (useBy === null) return ['It is missing.'];
  const last = lastUseBy(packedOn, rule);
  if (useBy > last) return [`It is too late. The last allowed is ${formatFullDate(last)}.`];
  return useBy < today ? ['It has passed.'] : [];
}

// ---- Processing batches ----

const batchFields = {
  productId: z.string().min(1, 'Choose a product.'),
  processorId: z.string().min(1, 'Choose a processor.'),
  /** The processor's own number for this work. */
  reference: optionalText(100),
  operator: text(100, 'Enter who was responsible.'),
  date: dateSchema,
  minute,
  heatTemperature: heat.nullable(),
  holdSeconds: wholeNumber(86_400).nullable(),
  coolTemperature: heat.nullable(),
  /** What came out, in the product's unit. */
  output: z
    .number('Enter an amount such as 95 or 95.5.')
    .int('Enter a whole number.')
    .min(1, 'Enter more than 0.')
    .max(100_000_000, 'This amount is too high.')
    .nullable(),
  notes: optionalText(1000),
  milk: z
    .array(
      z.object({
        collectionId: z.string().min(1),
        quantityMl: z
          .number('Enter litres such as 12 or 12.5.')
          .int()
          .min(1, 'Enter litres such as 12 or 12.5.')
          .max(10_000_000, 'This amount is too high.'),
      }),
    )
    .min(1, 'Choose the milk that was used.')
    .max(200)
    .refine((list) => new Set(list.map((m) => m.collectionId)).size === list.length, {
      message: 'Each collection can be listed once.',
    }),
};
export const createBatchSchema = z.object({ requestKey: z.uuid(), ...batchFields });
export type CreateBatch = z.infer<typeof createBatchSchema>;
export const correctBatchSchema = z.object({
  ...batchFields,
  version,
  /** Needed unless only missing details are filled in. */
  reason: optionalReason,
});
export type CorrectBatch = z.infer<typeof correctBatchSchema>;

const packFields = {
  packs: wholeNumber(1_000_000),
  packedOn: dateSchema,
  /** Null uses the product's shelf life. It may be earlier, never later. */
  useBy: dateSchema.nullable(),
  /** As printed on the pack. Empty uses the app's own number. */
  code: optionalText(50),
  packagingLot: optionalText(100),
};
export const createPackSchema = z.object({
  requestKey: z.uuid(),
  packId: z.string().min(1, 'Choose a pack size.'),
  ...packFields,
  /** Needed for an earlier use-by date. */
  reason: optionalReason,
});
export type CreatePack = z.infer<typeof createPackSchema>;
export const correctPackSchema = z.object({ ...packFields, version, reason: reasonSchema });
export type CorrectPack = z.infer<typeof correctPackSchema>;

export const holdPackSchema = z.object({ version, reason: reasonSchema });
export type HoldPack = z.infer<typeof holdPackSchema>;
export const decidePackSchema = z.object({
  decision: z.enum(['RELEASED', 'REJECTED']),
  version,
  /** Needed for everything except releasing new packs. */
  reason: optionalReason,
});
export type DecidePack = z.infer<typeof decidePackSchema>;

const linkSchema = z.object({ id: z.string(), number: z.string() });
const packSummarySchema = z.object({
  id: z.string(),
  number: z.string(),
  code: z.string(),
  status: z.enum(packStatuses),
  size: z.number(),
  packs: z.number(),
  packedOn: dateSchema,
  useBy: dateSchema.nullable(),
});
export const batchSummarySchema = z.object({
  id: z.string(),
  number: z.string(),
  product: z.object({ id: z.string(), name: z.string(), unit: productUnitSchema }),
  processorName: z.string(),
  date: dateSchema,
  packs: z.array(packSummarySchema),
});
export type BatchSummary = z.infer<typeof batchSummarySchema>;

export const batchEventLabels = {
  RECORDED: 'Batch recorded',
  CORRECTED: 'Batch corrected',
  PACKED: 'Packs recorded',
  PACKS_CORRECTED: 'Packs corrected',
  RELEASED: 'Released',
  HELD: 'Put on hold',
  REJECTED: 'Rejected',
  RECALLED: 'Recalled',
  LINKED: 'Linked to orders',
  UNLINKED: 'Removed from orders',
} as const;
export type BatchEventType = keyof typeof batchEventLabels;

export const batchPackSchema = packSummarySchema.extend({
  version: z.number(),
  packagingLot: z.string(),
  /** Packs already linked to orders. */
  linked: z.number(),
  /** Packs that were written off. */
  removed: z.number(),
  checks: z.array(releaseCheckSchema),
});
export type BatchPack = z.infer<typeof batchPackSchema>;
export const batchSchema = batchSummarySchema.extend({
  version: z.number(),
  processorId: z.string(),
  reference: z.string(),
  operator: z.string(),
  minute: z.number(),
  heatTemperature: z.number().nullable(),
  holdSeconds: z.number().nullable(),
  coolTemperature: z.number().nullable(),
  output: z.number().nullable(),
  notes: z.string(),
  packs: z.array(batchPackSchema),
  milk: z.array(
    z.object({
      collectionId: z.string(),
      number: z.string(),
      farmerName: z.string(),
      date: dateSchema,
      status: z.enum(collectionStatuses),
      quantityMl: z.number(),
      /** The most this batch could use of it. */
      availableMl: z.number(),
    }),
  ),
  /** Output that is neither packed nor written off. Null while the output is not known. */
  notPacked: z.number().nullable(),
  materials: z.array(
    z.object({
      lotId: z.string(),
      number: z.string(),
      name: z.string(),
      unit: productUnitSchema,
      quantity: z.number(),
      /** The most this batch could use of it. */
      available: z.number(),
    }),
  ),
  byProducts: z.array(
    z.object({
      name: z.string(),
      quantity: z.number(),
      unit: productUnitSchema,
      outcome: z.string(),
    }),
  ),
  /** Tests that can be recorded for this product. */
  tests: z.array(qualityTestSchema),
  results: z.array(qualityResultSchema),
  /** A test failed at some time, so only an Owner/Admin may release. */
  needsOwner: z.boolean(),
  recalls: z.array(linkSchema),
  events: z.array(
    z.object({
      id: z.string(),
      type: z.enum(Object.keys(batchEventLabels) as [BatchEventType]),
      packNumber: z.string().nullable(),
      by: z.string(),
      at: z.iso.datetime(),
      reason: z.string().nullable(),
      before: z.record(z.string(), z.unknown()).nullable(),
      after: z.record(z.string(), z.unknown()).nullable(),
    }),
  ),
});
export type Batch = z.infer<typeof batchSchema>;

export const batchFilterSchema = z.object({
  status: emptyToUndefined(z.enum(packStatuses)),
  from: emptyToUndefined(dateSchema),
  to: emptyToUndefined(dateSchema),
  cursor,
});
export type BatchFilter = z.infer<typeof batchFilterSchema>;

/** Accepted milk that is not used up. */
export const usableMilkSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      number: z.string(),
      farmerName: z.string(),
      date: dateSchema,
      leftMl: z.number(),
    }),
  ),
});
export type UsableMilk = z.infer<typeof usableMilkSchema>;

export const batchOverviewSchema = z.object({
  waiting: z.number(),
  held: z.number(),
  openRecalls: z.number(),
  /** Packs that are not released but are in orders not delivered yet. */
  blockedPacks: z.array(z.object({ number: z.string(), status: z.enum(packStatuses) })),
  expiringLicences: z.array(z.object({ id: z.string(), name: z.string(), expiresOn: dateSchema })),
});
export type BatchOverview = z.infer<typeof batchOverviewSchema>;

// ---- Which packs went into which orders ----

export const linkedPackSchema = z.object({
  id: z.string(),
  batchId: z.string(),
  number: z.string(),
  code: z.string(),
  status: z.enum(packStatuses),
  useBy: dateSchema.nullable(),
  quantity: z.number(),
});
export type LinkedPack = z.infer<typeof linkedPackSchema>;
export const batchLinksSchema = z.object({
  slots: z.array(
    z.object({
      slotId: z.string(),
      items: z.array(
        z.object({
          packId: z.string(),
          total: z.number(),
          linked: z.array(linkedPackSchema),
          /** Released packs that last until this date. Quantity is how many are left. */
          choices: z.array(linkedPackSchema),
        }),
      ),
    }),
  ),
});
export type BatchLinks = z.infer<typeof batchLinksSchema>;

export const linkPacksSchema = z.object({
  date: dateSchema,
  slotId: z.string().min(1),
  packBatchId: z.string().min(1, 'Choose a batch.'),
});
export type LinkPacks = z.infer<typeof linkPacksSchema>;
export const linkResultSchema = z.object({ linked: z.number(), stillMissing: z.number() });
export type LinkResult = z.infer<typeof linkResultSchema>;
/** Takes a batch out of one order, or out of every order of a slot and date. */
export const unlinkPacksSchema = z.object({
  packBatchId: z.string().min(1),
  from: z.union([
    z.object({ orderId: z.string().min(1) }),
    z.object({ date: dateSchema, slotId: z.string().min(1) }),
  ]),
  reason: reasonSchema,
});
export type UnlinkPacks = z.infer<typeof unlinkPacksSchema>;

export const orderPacksSchema = z.object({
  items: z.array(
    linkedPackSchema.extend({ name: z.string(), size: z.number(), unit: productUnitSchema }),
  ),
  /** Packs in the order that no batch is recorded for. */
  withoutBatch: z.number(),
});
export type OrderPacks = z.infer<typeof orderPacksSchema>;

// ---- Tracing ----

export const traceOrderSchema = z.object({
  id: z.string(),
  number: z.string(),
  status: orderStatusSchema,
  date: dateSchema,
  /** The packs concerned, not everything in the order. */
  packs: z.number(),
  /** Null for roles that may not see customers. */
  customer: z
    .object({
      id: z.string(),
      name: z.string(),
      phone: z.string().nullable(),
      email: z.string(),
    })
    .nullable(),
});
export type TraceOrder = z.infer<typeof traceOrderSchema>;

export const traceSchema = z.object({
  milk: z.array(
    linkSchema.extend({
      farmerName: z.string(),
      date: dateSchema,
      status: z.enum(collectionStatuses),
    }),
  ),
  batches: z.array(batchSummarySchema),
  /** Orders with a recorded link. */
  orders: z.array(traceOrderSchema),
  /** Packed or delivered orders that may contain these packs, because no batch was recorded. */
  possibleOrders: z.array(traceOrderSchema),
  recalls: z.array(linkSchema),
});
export type Trace = z.infer<typeof traceSchema>;
export const traceQuerySchema = z.object({
  /** A collection, batch, pack or order number, or a code printed on a pack. */
  number: text(100, 'Enter a number.'),
});
export type TraceQuery = z.infer<typeof traceQuerySchema>;

// ---- Recalls ----

export const recallSources = ['MILK', 'BATCH', 'PACKS'] as const;
export const startRecallSchema = z.object({
  requestKey: z.uuid(),
  source: z.enum(recallSources),
  /** The collection, processing batch or pack batch. */
  id: z.string().min(1),
  reason: reasonSchema,
});
export type StartRecall = z.infer<typeof startRecallSchema>;

export const recallEventLabels = {
  STARTED: 'Recall started',
  MESSAGE: 'Message sent to customers',
  NOTE: 'Note',
  COUNTED: 'Packs counted',
  CLOSED: 'Recall closed',
} as const;
export type RecallEventType = keyof typeof recallEventLabels;

export const recallSummarySchema = z.object({
  id: z.string(),
  number: z.string(),
  open: z.boolean(),
  startedAt: z.iso.datetime(),
  reason: z.string(),
  /** What it started from, such as a collection number. */
  sourceNumber: z.string(),
});
export type RecallSummary = z.infer<typeof recallSummarySchema>;

export const recallSchema = recallSummarySchema.extend({
  source: z.enum(recallSources),
  sourceId: z.string(),
  startedBy: z.string(),
  result: z.string().nullable(),
  closedBy: z.string().nullable(),
  packs: z.array(
    packSummarySchema.extend({
      batchId: z.string(),
      productName: z.string(),
      unit: productUnitSchema,
      kept: z.number(),
      destroyed: z.number(),
      lost: z.number(),
    }),
  ),
  orders: z.array(traceOrderSchema),
  possibleOrders: z.array(traceOrderSchema),
  /** Customers a message would reach: with linked packs, and with possibly affected orders too. */
  customers: z.object({ affected: z.number(), withPossible: z.number() }),
  events: z.array(
    z.object({
      id: z.string(),
      type: z.enum(Object.keys(recallEventLabels) as [RecallEventType]),
      by: z.string(),
      at: z.iso.datetime(),
      text: z.string(),
    }),
  ),
});
export type Recall = z.infer<typeof recallSchema>;

const packCount = z
  .number('Enter a whole number.')
  .int('Enter a whole number.')
  .min(0, 'Enter 0 or more.')
  .max(1_000_000, 'This is too high.');
export const countRecallSchema = z.object({
  /** Kept aside and not used. */
  kept: packCount,
  destroyed: packCount,
  /** Eaten, thrown away by the customer or unknown. */
  lost: packCount,
});
export type CountRecall = z.infer<typeof countRecallSchema>;
export const recallNoteSchema = z.object({ text: text(1000, 'Write a note.') });
export type RecallNote = z.infer<typeof recallNoteSchema>;
export const recallMessageSchema = z.object({
  requestKey: z.uuid(),
  title: text(100, 'Enter a title.'),
  text: text(2000, 'Write the message.'),
  includePossible: z.boolean(),
  /** The number of customers the person saw, so nobody else is messaged by accident. */
  customers: z.number().int().min(1, 'There is nobody to send it to.'),
});
export type RecallMessage = z.infer<typeof recallMessageSchema>;
export const closeRecallSchema = z.object({ result: text(2000, 'Write what happened.') });
export type CloseRecall = z.infer<typeof closeRecallSchema>;
