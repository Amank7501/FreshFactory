import { z } from 'zod';
import { dateSchema } from './business-time.js';
import { nameSchema, phoneSchema } from './common.js';
import { reasonSchema } from './staff.js';

// Fat and SNF are whole hundredths of a percent, so 4.25% is 425. Temperatures are whole tenths of
// a degree. Whole numbers keep every payment exact.
const HUNDREDTHS_PER_STEP = 10;

/** Reads a number as text, so 4.2 with two places becomes exactly 420. Anything else is NaN. */
export function parseDecimal(text: string, places: number): number {
  const match = /^(\d{1,6})(?:\.(\d+))?$/.exec(text.trim());
  const fraction = (match?.[2] ?? '').replace(/0+$/, '');
  if (!match || fraction.length > places) return Number.NaN;
  return Number(match[1]) * 10 ** places + Number(fraction.padEnd(places, '0') || 0);
}
export const formatPercent = (hundredths: number) => `${hundredths / 100}%`;
export const formatTemperature = (tenths: number) => `${tenths / 10} °C`;

const optionalText = (max: number) =>
  z.string().trim().max(max, `Use ${max} characters or fewer.`).default('');
const quantityMl = (message: string) =>
  z.number(message).int().min(1, message).max(10_000_000, 'This amount is too high.');
const percent = z
  .number('Enter a percentage such as 4.2.')
  .int()
  .min(0)
  .max(2000, 'Enter 20 or less.');
const temperature = z
  .number('Enter a temperature such as 4.5.')
  .int()
  .min(0)
  .max(600, 'Enter 60 or less.');

// ---- Farmers ----

const count = z.coerce
  .number('Enter a whole number.')
  .int('Enter a whole number.')
  .min(0, 'Enter 0 or more.')
  .max(10_000, 'This is too many.');
export const farmerInputSchema = z
  .object({
    name: nameSchema,
    phone: phoneSchema,
    farmName: optionalText(100),
    location: z
      .string()
      .trim()
      .min(1, 'Enter where the farm is.')
      .max(300, 'Use 300 characters or fewer.'),
    cows: count,
    buffaloes: count,
    /** What the farmer usually brings in a day. */
    dailySupplyMl: quantityMl('Enter litres such as 40 or 40.5.').nullable(),
    agreementFrom: dateSchema.nullable(),
    agreementUntil: dateSchema.nullable(),
    notes: optionalText(1000),
    active: z.boolean(),
  })
  .refine((v) => !v.agreementFrom || !v.agreementUntil || v.agreementUntil >= v.agreementFrom, {
    path: ['agreementUntil'],
    message: 'This must not be before the start.',
  });
export type FarmerInput = z.infer<typeof farmerInputSchema>;

export const documentTypeLabels = {
  AGREEMENT: 'Agreement',
  LICENCE: 'Registration or licence',
  TEST_REPORT: 'Test report',
  OTHER: 'Other',
} as const;
export type FarmerDocumentType = keyof typeof documentTypeLabels;
export const documentTypes = Object.keys(documentTypeLabels) as [
  FarmerDocumentType,
  ...FarmerDocumentType[],
];

export const documentInputSchema = z.object({
  type: z.enum(documentTypes),
  label: z.string().trim().min(1, 'Enter a name.').max(100, 'Use 100 characters or fewer.'),
  expiresOn: z.preprocess((value) => value || null, dateSchema.nullable()),
});
export type DocumentInput = z.infer<typeof documentInputSchema>;
export const documentCheckSchema = z.object({ checked: z.boolean() });

export const farmerDocumentSchema = z.object({
  id: z.string(),
  type: z.enum(documentTypes),
  label: z.string(),
  isPdf: z.boolean(),
  expiresOn: dateSchema.nullable(),
  /** Who read it and found it in order. Null when nobody has. */
  checkedBy: z.string().nullable(),
  uploadedAt: z.iso.datetime(),
});
export type FarmerDocument = z.infer<typeof farmerDocumentSchema>;

export const farmerSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  phone: z.string(),
  farmName: z.string(),
  location: z.string(),
  active: z.boolean(),
});
export type FarmerSummary = z.infer<typeof farmerSummarySchema>;

export const farmerSchema = farmerSummarySchema.extend({
  cows: z.number(),
  buffaloes: z.number(),
  dailySupplyMl: z.number().nullable(),
  agreementFrom: dateSchema.nullable(),
  agreementUntil: dateSchema.nullable(),
  notes: z.string(),
  hasPaymentDetails: z.boolean(),
  /** Null for roles that may not open them. */
  documents: z.array(farmerDocumentSchema).nullable(),
});
export type Farmer = z.infer<typeof farmerSchema>;

export const farmerFilterSchema = z.object({
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((value) => value || undefined),
  active: z.stringbool().optional(),
  cursor: z.uuid().optional(),
});
export type FarmerFilter = z.infer<typeof farmerFilterSchema>;

// ---- Payment details ----

export const paymentDetailsSchema = z.discriminatedUnion('method', [
  z.object({
    method: z.literal('BANK'),
    accountName: nameSchema,
    accountNumber: z
      .string()
      .transform((value) => value.replace(/\s/g, ''))
      .pipe(z.string().regex(/^\d{9,18}$/, 'Enter 9 to 18 digits.')),
    ifsc: z
      .string()
      .trim()
      .toUpperCase()
      .pipe(z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a code such as ABCD0123456.')),
  }),
  z.object({
    method: z.literal('UPI'),
    upiId: z
      .string()
      .trim()
      .regex(/^[\w.-]{2,100}@[A-Za-z][\w.-]{1,60}$/, 'Enter a UPI ID such as name@bank.'),
  }),
]);
export type PaymentDetails = z.infer<typeof paymentDetailsSchema>;

// ---- Rates ----

const paise = (max: number) =>
  z
    .number('Enter an amount such as 40 or 40.50.')
    .int()
    .min(0, 'Enter 0 or more.')
    .max(max, 'This amount is too high.');
export const farmerRateSchema = z.object({
  startsOn: dateSchema,
  basePaise: paise(100_000),
  standardFat: percent,
  standardSnf: percent,
  /** For each 0.1 above or below the standard. Zero in both gives a flat price. */
  fatStepPaise: paise(10_000),
  snfStepPaise: paise(10_000),
});
export type FarmerRate = z.infer<typeof farmerRateSchema>;

type RateTerms = Omit<FarmerRate, 'startsOn'>;

/** The price of one litre, rounded to the nearest paisa and never below zero. */
export function ratePerLitre(rate: RateTerms, fat: number, snf: number): number {
  const steps =
    (fat - rate.standardFat) * rate.fatStepPaise + (snf - rate.standardSnf) * rate.snfStepPaise;
  return Math.max(
    0,
    Math.round((rate.basePaise * HUNDREDTHS_PER_STEP + steps) / HUNDREDTHS_PER_STEP),
  );
}
/** Uses the rounded price, so a statement can be checked with a calculator. */
export const milkAmount = (quantityMl: number, pricePaise: number): number =>
  Math.round((quantityMl * pricePaise) / 1000);

/** The latest rate that has started on a date. */
export const rateOn = <T extends { startsOn: string }>(rates: T[], date: string): T | undefined =>
  rates
    .filter((rate) => rate.startsOn <= date)
    .reduce<T | undefined>((a, b) => (a && a.startsOn > b.startsOn ? a : b), undefined);

// ---- Collection settings ----

const limitNames = [
  'maxTemperature',
  'minFat',
  'maxFat',
  'minSnf',
  'maxSnf',
] as const satisfies readonly string[];
export const collectionSettingsSchema = z
  .object({
    /** Milk can be accepted only once all five are set. */
    maxTemperature: temperature.nullable(),
    minFat: percent.nullable(),
    maxFat: percent.nullable(),
    minSnf: percent.nullable(),
    maxSnf: percent.nullable(),
    /** The length of the period a new settlement suggests. */
    periodDays: z.number('Enter a whole number.').int('Enter a whole number.').min(1).max(92),
    documentWarningDays: z
      .number('Enter a whole number.')
      .int('Enter a whole number.')
      .min(1)
      .max(365),
  })
  .superRefine((v, ctx) => {
    const missing = limitNames.filter((name) => v[name] === null);
    if (missing.length > 0 && missing.length < limitNames.length) {
      for (const name of missing) {
        ctx.addIssue({ code: 'custom', path: [name], message: 'Set all limits or none.' });
      }
    }
    for (const [low, high] of [
      ['minFat', 'maxFat'],
      ['minSnf', 'maxSnf'],
    ] as const) {
      if (v[low] !== null && v[high] !== null && v[low] > v[high]) {
        ctx.addIssue({ code: 'custom', path: [high], message: 'This is below the smallest.' });
      }
    }
  });
export type CollectionSettings = z.infer<typeof collectionSettingsSchema>;

export interface Readings {
  temperature: number | null;
  fat: number | null;
  snf: number | null;
}

/** Everything that stops milk from being accepted. The API enforces it and the app explains it. */
export function acceptProblems(readings: Readings, limits: CollectionSettings): string[] {
  const { temperature, fat, snf } = readings;
  const { maxTemperature, minFat, maxFat, minSnf, maxSnf } = limits;
  if (
    maxTemperature === null ||
    minFat === null ||
    maxFat === null ||
    minSnf === null ||
    maxSnf === null
  ) {
    return ['An Owner/Admin has not set the acceptance limits yet.'];
  }
  const problems: string[] = [];
  if (temperature === null) problems.push('The temperature is missing.');
  else if (temperature > maxTemperature) {
    problems.push(
      `The temperature is ${formatTemperature(temperature)}. The limit is ${formatTemperature(maxTemperature)}.`,
    );
  }
  for (const [label, value, min, max] of [
    ['Fat', fat, minFat, maxFat],
    ['SNF', snf, minSnf, maxSnf],
  ] as const) {
    if (value === null) problems.push(`${label} is missing.`);
    else if (value < min || value > max) {
      problems.push(
        `${label} is ${formatPercent(value)}. It must be ${formatPercent(min)} to ${formatPercent(max)}.`,
      );
    }
  }
  return problems;
}

// ---- Collections ----

export const milkSessionLabels = { MORNING: 'Morning', EVENING: 'Evening' } as const;
export type MilkSession = keyof typeof milkSessionLabels;
export const milkSessions = Object.keys(milkSessionLabels) as [MilkSession, ...MilkSession[]];

export const collectionStatusLabels = {
  RECORDED: 'Waiting for a decision',
  ACCEPTED: 'Accepted',
  HELD: 'On hold',
  REJECTED: 'Rejected',
} as const;
export type CollectionStatus = keyof typeof collectionStatusLabels;
export const collectionStatuses = Object.keys(collectionStatusLabels) as [
  CollectionStatus,
  ...CollectionStatus[],
];

const collectionFields = {
  session: z.enum(milkSessions),
  date: dateSchema,
  /** Minutes after midnight in India. */
  minute: z.number('Enter a time.').int().min(0).max(1439),
  quantityMl: quantityMl('Enter litres such as 12 or 12.5.'),
  place: z
    .string()
    .trim()
    .min(1, 'Enter where it was collected.')
    .max(100, 'Use 100 characters or fewer.'),
  /** Such as a can or tanker number. */
  container: optionalText(50),
  temperature: temperature.nullable(),
  fat: percent.nullable(),
  snf: percent.nullable(),
  notes: optionalText(500),
  /** The delivery date this milk is meant for. */
  forDate: dateSchema,
};
export const createCollectionSchema = z.object({
  /** Made once per form, so pressing the button twice cannot record the milk twice. */
  requestKey: z.uuid(),
  farmerId: z.string().min(1, 'Choose a farmer.'),
  ...collectionFields,
});
export type CreateCollection = z.infer<typeof createCollectionSchema>;

export const correctCollectionSchema = z.object({
  ...collectionFields,
  /** The version the person saw. */
  version: z.number().int(),
  /** Needed unless only missing readings are filled in. */
  reason: z.preprocess((value) => value || undefined, reasonSchema.optional()),
});
export type CorrectCollection = z.infer<typeof correctCollectionSchema>;

export const decideCollectionSchema = z.object({
  decision: z.enum(['ACCEPTED', 'HELD', 'REJECTED']),
  version: z.number().int(),
  /** Needed for everything except accepting new milk. */
  reason: z.preprocess((value) => value || undefined, reasonSchema.optional()),
});
export type DecideCollection = z.infer<typeof decideCollectionSchema>;

export const collectionSummarySchema = z.object({
  id: z.string(),
  number: z.string(),
  farmer: z.object({ id: z.string(), name: z.string() }),
  status: z.enum(collectionStatuses),
  date: dateSchema,
  session: z.enum(milkSessions),
  quantityMl: z.number(),
  temperature: z.number().nullable(),
  fat: z.number().nullable(),
  snf: z.number().nullable(),
});
export type CollectionSummary = z.infer<typeof collectionSummarySchema>;

export const collectionEventLabels = {
  RECORDED: 'Recorded',
  CORRECTED: 'Corrected',
  ACCEPTED: 'Accepted',
  HELD: 'Put on hold',
  REJECTED: 'Rejected',
} as const;
export type CollectionEventType = keyof typeof collectionEventLabels;

export const collectionSchema = collectionSummarySchema.extend({
  version: z.number(),
  minute: z.number(),
  place: z.string(),
  container: z.string(),
  notes: z.string(),
  forDate: dateSchema,
  /** Why it cannot be accepted as it is. */
  problems: z.array(z.string()),
  /** Part of an approved settlement, so nothing about it can change. */
  isLocked: z.boolean(),
  events: z.array(
    z.object({
      id: z.string(),
      type: z.enum(Object.keys(collectionEventLabels) as [CollectionEventType]),
      by: z.string(),
      at: z.iso.datetime(),
      reason: z.string().nullable(),
      /** Only what changed in a correction. */
      before: z.record(z.string(), z.unknown()).nullable(),
      after: z.record(z.string(), z.unknown()).nullable(),
    }),
  ),
});
export type Collection = z.infer<typeof collectionSchema>;

const emptyToUndefined = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());
export const collectionFilterSchema = z.object({
  status: emptyToUndefined(z.enum(collectionStatuses)),
  farmerId: emptyToUndefined(z.string().max(100)),
  from: emptyToUndefined(dateSchema),
  to: emptyToUndefined(dateSchema),
  cursor: z.uuid().optional(),
});
export type CollectionFilter = z.infer<typeof collectionFilterSchema>;

const MAX_RANGE_DAYS = 92;
const DAY_MS = 24 * 60 * 60_000;
export const milkRangeSchema = z
  .object({ from: dateSchema, to: dateSchema })
  .refine((v) => v.to >= v.from, { path: ['to'], message: 'This must not be before the start.' })
  .refine((v) => Date.parse(v.to) - Date.parse(v.from) < MAX_RANGE_DAYS * DAY_MS, {
    path: ['to'],
    message: `Choose ${MAX_RANGE_DAYS} days or fewer.`,
  });
export type MilkRange = z.infer<typeof milkRangeSchema>;

/** Millilitres by what was decided. */
export const milkTotalsSchema = z.object({
  accepted: z.number(),
  rejected: z.number(),
  held: z.number(),
  waiting: z.number(),
});
export type MilkTotals = z.infer<typeof milkTotalsSchema>;

export const milkSummarySchema = z.object({
  rows: z.array(
    milkTotalsSchema.extend({
      farmer: z.object({ id: z.string(), name: z.string() }),
      date: dateSchema,
    }),
  ),
  total: milkTotalsSchema,
});
export type MilkSummary = z.infer<typeof milkSummarySchema>;

export const milkOverviewSchema = z.object({
  waiting: z.number(),
  held: z.number(),
  expiringDocuments: z.array(
    z.object({
      farmerId: z.string(),
      farmerName: z.string(),
      label: z.string(),
      expiresOn: dateSchema,
    }),
  ),
  /** Milk by the delivery date it is for: today and tomorrow. */
  days: z.array(
    z.object({
      date: dateSchema,
      /** From confirmed supply plans. Null when none is confirmed. */
      neededMl: z.number().nullable(),
      /** A planned product has no milk figure, so more is needed than counted. */
      isIncomplete: z.boolean(),
      acceptedMl: z.number(),
      waitingMl: z.number(),
    }),
  ),
});
export type MilkOverview = z.infer<typeof milkOverviewSchema>;

// ---- Settlements ----

export const settlementStatusLabels = {
  DRAFT: 'Draft',
  APPROVED: 'Approved, to pay',
  PAID: 'Paid',
} as const;
export type SettlementStatus = keyof typeof settlementStatusLabels;
export const settlementStatuses = Object.keys(settlementStatusLabels) as [
  SettlementStatus,
  ...SettlementStatus[],
];

export const createSettlementSchema = milkRangeSchema.safeExtend({
  farmerId: z.string().min(1, 'Choose a farmer.'),
});
export type CreateSettlement = z.infer<typeof createSettlementSchema>;

export const settlementAdjustmentSchema = z.object({
  /** Negative to pay the farmer less. */
  amountPaise: z
    .number('Enter an amount such as 20 or 20.50.')
    .int()
    .min(-10_000_000, 'This amount is too high.')
    .max(10_000_000, 'This amount is too high.')
    .refine((v) => v !== 0, 'Enter an amount.'),
  reason: reasonSchema,
});
export type SettlementAdjustment = z.infer<typeof settlementAdjustmentSchema>;

/** The total the person saw, so nothing else can be approved by accident. */
export const approveSettlementSchema = z.object({ totalPaise: z.number().int() });
export type ApproveSettlement = z.infer<typeof approveSettlementSchema>;

export const paySettlementSchema = z.object({
  paidOn: dateSchema,
  reference: z
    .string()
    .trim()
    .min(1, 'Enter the payment reference.')
    .max(100, 'Use 100 characters or fewer.'),
});
export type PaySettlement = z.infer<typeof paySettlementSchema>;

export const settlementSummarySchema = z.object({
  id: z.string(),
  number: z.string(),
  farmer: z.object({ id: z.string(), name: z.string() }),
  status: z.enum(settlementStatuses),
  from: dateSchema,
  to: dateSchema,
  /** Null in a draft while a rate is missing. Lists leave it out until it is approved. */
  totalPaise: z.number().nullable(),
});
export type SettlementSummary = z.infer<typeof settlementSummarySchema>;

export const settlementLineSchema = z.object({
  collectionId: z.string(),
  number: z.string(),
  date: dateSchema,
  session: z.enum(milkSessions),
  quantityMl: z.number(),
  fat: z.number(),
  snf: z.number(),
  /** Null while no rate covers this date. */
  rate: farmerRateSchema.nullable(),
  pricePaise: z.number().nullable(),
  amountPaise: z.number().nullable(),
});
export type SettlementLine = z.infer<typeof settlementLineSchema>;

export const settlementSchema = settlementSummarySchema.extend({
  lines: z.array(settlementLineSchema),
  adjustments: z.array(
    z.object({ id: z.string(), amountPaise: z.number(), reason: z.string(), by: z.string() }),
  ),
  /** Milk up to the end of the period that is still waiting or on hold, and so left out. */
  undecided: z.number(),
  preparedBy: z.string(),
  approvedBy: z.string().nullable(),
  approvedAt: z.iso.datetime().nullable(),
  paidOn: dateSchema.nullable(),
  paidBy: z.string().nullable(),
  reference: z.string().nullable(),
});
export type Settlement = z.infer<typeof settlementSchema>;

export const settlementFilterSchema = z.object({
  status: emptyToUndefined(z.enum(settlementStatuses)),
  farmerId: emptyToUndefined(z.string().max(100)),
  cursor: z.uuid().optional(),
});
export type SettlementFilter = z.infer<typeof settlementFilterSchema>;

export const farmerEntryLabels = {
  MILK: 'Accepted milk',
  ADJUSTMENT: 'Corrections',
  PAYMENT: 'Paid',
} as const;
export type FarmerEntryType = keyof typeof farmerEntryLabels;

/** Rates, and what was approved and paid. */
export const farmerAccountSchema = z.object({
  owedPaise: z.number(),
  entries: z.array(
    z.object({
      id: z.string(),
      type: z.enum(Object.keys(farmerEntryLabels) as [FarmerEntryType]),
      /** Positive when it is owed to the farmer. */
      amountPaise: z.number(),
      at: z.iso.datetime(),
      settlement: z.object({ id: z.string(), number: z.string() }),
    }),
  ),
  rates: z.array(farmerRateSchema),
});
export type FarmerAccount = z.infer<typeof farmerAccountSchema>;
