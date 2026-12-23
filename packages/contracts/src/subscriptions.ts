import { z } from 'zod';
import { dateSchema, weekdayOf } from './business-time.js';
import { orderAddressSchema, orderLinkSchema } from './orders.js';
import { productUnitSchema, type ProductUnit } from './money-and-units.js';
import { reasonSchema } from './staff.js';

const whole = (min: number, max: number) =>
  z.coerce
    .number('Enter a whole number.')
    .int('Enter a whole number.')
    .min(min, `Enter ${min} or more.`)
    .max(max, `Enter ${max} or less.`);
const amountPaise = z
  .number('Enter an amount such as 200 or 200.50.')
  .int()
  .min(100, 'Enter ₹1 or more.')
  .max(10_000_000, 'This amount is too high.');

// ---- Settings ----

export const subscriptionSettingsSchema = z
  .object({
    minTopUpPaise: amountPaise,
    maxTopUpPaise: amountPaise,
    maxBalancePaise: amountPaise,
    /** A message is sent when the balance covers fewer coming deliveries than this. */
    lowBalanceDeliveries: whole(1, 30),
    /** After this many deliveries in a row without enough balance, the plan pauses. */
    maxMissed: whole(1, 30),
    maxPauseDays: whole(1, 365),
    bufferPercent: whole(0, 100),
  })
  .refine((v) => v.minTopUpPaise <= v.maxTopUpPaise, {
    path: ['maxTopUpPaise'],
    message: 'This must not be below the smallest amount.',
  })
  .refine((v) => v.maxTopUpPaise <= v.maxBalancePaise, {
    path: ['maxBalancePaise'],
    message: 'This must not be below the largest amount to add.',
  });
export type SubscriptionSettings = z.infer<typeof subscriptionSettingsSchema>;

// ---- Plans ----

export const subscriptionStatuses = ['ACTIVE', 'PAUSED', 'CANCELLED'] as const;
export const subscriptionStatusSchema = z.enum(subscriptionStatuses);
export type SubscriptionStatus = z.infer<typeof subscriptionStatusSchema>;
export const subscriptionStatusLabels: Record<SubscriptionStatus, string> = {
  ACTIVE: 'Active',
  PAUSED: 'Paused, low balance',
  CANCELLED: 'Cancelled',
};

export const planDeliveryStatuses = ['PLANNED', 'SKIPPED', 'ORDERED', 'MISSED'] as const;
export type PlanDeliveryStatus = (typeof planDeliveryStatuses)[number];

/** Why a delivery has no place yet, or was not made. */
export const planProblemLabels = {
  UNAVAILABLE: 'The product is not available',
  NOT_SERVED: 'We do not deliver to this address',
  CLOSED: 'There is no delivery at this time',
  FULL: 'This delivery time is full',
  NOT_ENOUGH: 'Not enough is left for this date',
  LOW_BALANCE: 'There was not enough money in the balance',
  TOO_LATE: 'We could not prepare it in time',
} as const;
export type PlanProblem = keyof typeof planProblemLabels;
const planProblemSchema = z.enum(Object.keys(planProblemLabels) as [PlanProblem, ...PlanProblem[]]);

const quantity = z.coerce
  .number('Enter a whole number.')
  .int('Enter a whole number.')
  .min(1, 'Enter 1 or more.')
  .max(1000, 'This is too many.');
const weekdays = z
  .array(z.number().int().min(0).max(6))
  .min(1, 'Choose at least one day.')
  .transform((days) => [...new Set(days)].sort());

export const updateSubscriptionSchema = z.object({
  quantity,
  weekdays,
  slotId: z.string().min(1, 'Choose a delivery time.'),
  addressId: z.string().min(1, 'Choose an address.'),
});
export type UpdateSubscription = z.infer<typeof updateSubscriptionSchema>;

export const createSubscriptionSchema = updateSubscriptionSchema.extend({
  /** Made once per form, so pressing the button twice cannot start two plans. */
  requestKey: z.uuid(),
  packId: z.string().min(1).max(100),
  startDate: dateSchema,
});
export type CreateSubscription = z.infer<typeof createSubscriptionSchema>;

/** Deliveries stop from the first date and start again on the second. */
export const pauseSchema = z
  .object({ from: dateSchema, until: dateSchema })
  .refine((v) => v.until > v.from, {
    path: ['until'],
    message: 'Choose a date after the pause starts.',
  });
export type Pause = z.infer<typeof pauseSchema>;

export const changeDeliverySchema = z.object({
  skip: z.boolean(),
  /** For this date only. Left out, it stays as it is. */
  quantity: quantity.optional(),
});
export type ChangeDelivery = z.infer<typeof changeDeliverySchema>;

export const planDeliverySchema = z.object({
  date: dateSchema,
  status: z.enum(planDeliveryStatuses),
  quantity: z.number(),
  slotName: z.string(),
  startMinute: z.number(),
  endMinute: z.number(),
  cutoffAt: z.iso.datetime(),
  /** Set on a planned delivery without a place yet, and on one that was not made. */
  problem: planProblemSchema.nullable(),
  order: orderLinkSchema.nullable(),
  canChange: z.boolean(),
});
export type PlanDelivery = z.infer<typeof planDeliverySchema>;

export const subscriptionSummarySchema = z.object({
  id: z.string(),
  number: z.string(),
  status: subscriptionStatusSchema,
  product: z.object({
    packId: z.string(),
    name: z.string(),
    slug: z.string(),
    size: z.number(),
    unit: productUnitSchema,
    /** Today's price for one pack. Null when it cannot be bought. */
    pricePaise: z.number().nullable(),
  }),
  quantity: z.number(),
  weekdays: z.array(z.number()),
  startDate: dateSchema,
  pausedFrom: dateSchema.nullable(),
  /** The first date with deliveries again. */
  resumeOn: dateSchema.nullable(),
  /** The next one that is still planned or already ordered. */
  nextDate: dateSchema.nullable(),
});
export type SubscriptionSummary = z.infer<typeof subscriptionSummarySchema>;

export const subscriptionSchema = subscriptionSummarySchema.extend({
  slotId: z.string(),
  slotName: z.string(),
  startMinute: z.number(),
  endMinute: z.number(),
  /** Null when the address was deleted after the plan ended. */
  addressId: z.string().nullable(),
  address: orderAddressSchema.nullable(),
  /** For each delivery with the usual quantity, at today's price and fee. */
  deliveryPaise: z.number().nullable(),
  /** Coming ones first by date, then the latest past ones. */
  coming: z.array(planDeliverySchema),
  past: z.array(planDeliverySchema),
});
export type Subscription = z.infer<typeof subscriptionSchema>;

/** The one rule for which dates a plan covers. */
export function isPlanDate(
  plan: {
    weekdays: number[];
    startDate: string;
    pausedFrom: string | null;
    resumeOn: string | null;
  },
  date: string,
): boolean {
  if (date < plan.startDate || !plan.weekdays.includes(weekdayOf(date))) return false;
  const isPaused =
    plan.pausedFrom !== null &&
    plan.resumeOn !== null &&
    date >= plan.pausedFrom &&
    date < plan.resumeOn;
  return !isPaused;
}

const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const weekdayName = (day: number) => dayNames[day] ?? '';
export function formatWeekdays(days: number[]): string {
  if (days.length === 7) return 'Every day';
  // Weeks are read from Monday.
  return [...days]
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
    .map(weekdayName)
    .join(', ');
}

// ---- Balance ----

export const balanceEntryLabels = {
  TOP_UP: 'Money added',
  DELIVERY: 'Delivery',
  DELIVERY_RETURN: 'Returned for a delivery',
  BALANCE_RETURN: 'Returned to you',
  ADJUSTMENT: 'Corrected by FreshFactory',
} as const;
export type BalanceEntryType = keyof typeof balanceEntryLabels;

export const balanceEntrySchema = z.object({
  id: z.string(),
  type: z.enum(Object.keys(balanceEntryLabels) as [BalanceEntryType, ...BalanceEntryType[]]),
  /** Positive when money came in. */
  amountPaise: z.number(),
  at: z.iso.datetime(),
  order: orderLinkSchema.nullable(),
});

export const balanceReturnStatuses = ['PENDING', 'APPROVED', 'DECLINED'] as const;
export const balanceReturnStatusSchema = z.enum(balanceReturnStatuses);
export type BalanceReturnStatus = z.infer<typeof balanceReturnStatusSchema>;
export const balanceReturnStatusLabels: Record<BalanceReturnStatus, string> = {
  PENDING: 'Waiting',
  APPROVED: 'Approved',
  DECLINED: 'Declined',
};

export const balanceSchema = z.object({
  balancePaise: z.number(),
  entries: z.array(balanceEntrySchema),
  /** The latest request to return unused money. */
  latestReturn: z
    .object({
      amountPaise: z.number(),
      status: balanceReturnStatusSchema,
      /** False while a refund is still on its way. */
      isComplete: z.boolean(),
    })
    .nullable(),
});
export type Balance = z.infer<typeof balanceSchema>;

export const createTopUpSchema = z.object({ requestKey: z.uuid(), amountPaise });
export type CreateTopUp = z.infer<typeof createTopUpSchema>;

export const topUpSchema = z.object({
  id: z.string(),
  amountPaise: z.number(),
  status: z.enum(['PENDING', 'PAID', 'FAILED']),
});
export type TopUp = z.infer<typeof topUpSchema>;

export const requestReturnSchema = z.object({ amountPaise });
export type RequestReturn = z.infer<typeof requestReturnSchema>;

// ---- Staff ----

const optionalText = z
  .string()
  .trim()
  .max(100)
  .optional()
  .transform((value) => value || undefined);
export const subscriptionFilterSchema = z.object({
  search: optionalText,
  status: z.preprocess(
    (value) => (value === '' ? undefined : value),
    subscriptionStatusSchema.optional(),
  ),
  cursor: z.uuid().optional(),
});
export type SubscriptionFilter = z.infer<typeof subscriptionFilterSchema>;

export const adminSubscriptionSummarySchema = subscriptionSummarySchema.extend({
  customerId: z.string(),
  customerName: z.string(),
});
export type AdminSubscriptionSummary = z.infer<typeof adminSubscriptionSummarySchema>;

export const adminSubscriptionSchema = subscriptionSchema.extend({
  customerId: z.string(),
  customerName: z.string(),
});
export type AdminSubscription = z.infer<typeof adminSubscriptionSchema>;

export const adminPauseSchema = pauseSchema.safeExtend({ reason: reasonSchema });
export type AdminPause = z.infer<typeof adminPauseSchema>;
export const adminChangeDeliverySchema = z.object({ skip: z.boolean(), reason: reasonSchema });
export type AdminChangeDelivery = z.infer<typeof adminChangeDeliverySchema>;
export const planReasonSchema = z.object({ reason: reasonSchema });

export const adminRequestReturnSchema = requestReturnSchema.extend({ reason: reasonSchema });
export type AdminRequestReturn = z.infer<typeof adminRequestReturnSchema>;

export const adjustBalanceSchema = z.object({
  requestKey: z.uuid(),
  /** Negative to take money away. */
  amountPaise: z
    .number('Enter an amount such as 20 or 20.50.')
    .int()
    .min(-10_000_000, 'This amount is too high.')
    .max(10_000_000, 'This amount is too high.')
    .refine((v) => v !== 0, 'Enter an amount.'),
  reason: reasonSchema,
});
export type AdjustBalance = z.infer<typeof adjustBalanceSchema>;

export const approveReturnSchema = z.object({
  /** Needed when part of the money cannot go back to the original payments. */
  transferReference: z
    .string()
    .trim()
    .max(100, 'Use 100 characters or fewer.')
    .optional()
    .transform((value) => value || undefined),
});
export type ApproveReturn = z.infer<typeof approveReturnSchema>;

export const balanceReturnSchema = z.object({
  id: z.string(),
  customer: z.object({ id: z.string(), name: z.string() }),
  amountPaise: z.number(),
  balancePaise: z.number(),
  /** The part to pay by bank transfer, because the payments are too old or already returned. */
  transferPaise: z.number(),
  transferReference: z.string().nullable(),
  reason: z.string().nullable(),
  status: balanceReturnStatusSchema,
  isComplete: z.boolean(),
  /** Null when the customer asked. */
  requestedBy: z.string().nullable(),
  requestedAt: z.iso.datetime(),
  decidedBy: z.string().nullable(),
  decidedAt: z.iso.datetime().nullable(),
  decisionReason: z.string().nullable(),
});
export type BalanceReturn = z.infer<typeof balanceReturnSchema>;

// ---- Demand and supply ----

/** Amounts are measured per litre, per kilogram or per piece. */
export const measureOf = (unit: ProductUnit) => (unit === 'PIECE' ? 1 : 1000);

export const measureLabels: Record<ProductUnit, string> = {
  ML: 'litre',
  G: 'kilogram',
  PIECE: 'piece',
};

/** Milk in millilitres for an ordered amount, with the buffer, rounded up. */
export function milkNeeded(
  amount: number,
  unit: ProductUnit,
  milkMlPerMeasure: number,
  bufferPercent: number,
): number {
  // Whole numbers until the last step, so nothing is lost to rounding.
  return Math.ceil((amount * milkMlPerMeasure * (100 + bufferPercent)) / (measureOf(unit) * 100));
}

export const milkFigureSchema = z.object({
  milkMlPerMeasure: whole(0, 100_000).nullable(),
});
export type MilkFigure = z.infer<typeof milkFigureSchema>;

const supplyLineSchema = z.object({
  productId: z.string(),
  name: z.string(),
  unit: productUnitSchema,
  amount: z.number(),
  milkMlPerMeasure: z.number().nullable(),
  adjustmentMl: z.number(),
  reason: z.string().nullable(),
  /** Null when the product has no milk figure. */
  milkMl: z.number().nullable(),
});
export type SupplyLine = z.infer<typeof supplyLineSchema>;

export const supplyPlanSchema = z.object({
  /** Goes up each time the plan is confirmed again. */
  version: z.number(),
  bufferPercent: z.number(),
  confirmedBy: z.string(),
  confirmedAt: z.iso.datetime(),
  lines: z.array(supplyLineSchema),
});
export type SupplyPlan = z.infer<typeof supplyPlanSchema>;

export const demandSchema = z.object({
  date: dateSchema,
  bufferPercent: z.number(),
  slots: z.array(
    z.object({
      slotId: z.string(),
      zoneName: z.string(),
      slotName: z.string(),
      startMinute: z.number(),
      endMinute: z.number(),
      cutoffAt: z.iso.datetime(),
      /** The cutoff has passed and every plan delivery has been handled. */
      isFinal: z.boolean(),
      products: z.array(
        z.object({
          productId: z.string(),
          name: z.string(),
          unit: productUnitSchema,
          milkMlPerMeasure: z.number().nullable(),
          fromPlans: z.number(),
          fromOrders: z.number(),
        }),
      ),
      supplyPlan: supplyPlanSchema.nullable(),
    }),
  ),
});
export type Demand = z.infer<typeof demandSchema>;

export const confirmSupplySchema = z.object({
  date: dateSchema,
  slotId: z.string().min(1),
  /** The version the person saw, or 0 when there was none. */
  version: z.number().int().min(0),
  bufferPercent: whole(0, 100),
  adjustments: z
    .array(
      z.object({
        productId: z.string().min(1),
        ml: z
          .number('Enter litres such as 2 or -1.5.')
          .int()
          .min(-100_000_000, 'This correction is too large.')
          .max(100_000_000, 'This correction is too large.'),
        reason: reasonSchema,
      }),
    )
    .max(200),
});
export type ConfirmSupply = z.infer<typeof confirmSupplySchema>;
