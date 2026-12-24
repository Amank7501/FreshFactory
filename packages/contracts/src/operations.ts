import { z } from 'zod';
import { dateSchema } from './business-time.js';
import { addressSchema } from './customer.js';
import { productUnitSchema } from './money-and-units.js';
import { nextStep, preparationSteps, previousStep } from './order-steps.js';
import {
  adminOrderSummarySchema,
  cartItemSchema,
  orderLinkSchema,
  orderStatusSchema,
} from './orders.js';
import { reasonSchema } from './staff.js';
import { ticketLinkSchema } from './support.js';

// ---- Order queue ----

const optionalId = z
  .string()
  .max(100)
  .optional()
  .transform((value) => value || undefined);
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

export const searchSchema = z
  .string()
  .trim()
  .max(100)
  .optional()
  .transform((value) => value || undefined);

export const orderFilterSchema = z.object({
  search: searchSchema,
  date: optional(dateSchema),
  zoneId: optionalId,
  slotId: optionalId,
  status: optional(orderStatusSchema),
  cursor: optional(z.uuid()),
});
export type OrderFilter = z.infer<typeof orderFilterSchema>;

const stepSchema = z.enum(preparationSteps);

/** Moves orders one step forward, or one step back with a reason. */
export const changeStepSchema = z
  .object({
    orderIds: z
      .array(z.string().min(1))
      .min(1, 'Choose an order.')
      .max(100, 'Choose 100 or fewer.'),
    /** The status the person saw. An order that has moved on since is left alone. */
    from: stepSchema,
    to: stepSchema,
    reason: reasonSchema.optional(),
  })
  .refine((v) => v.to === nextStep(v.from) || v.to === previousStep(v.from), {
    message: 'Orders move one step at a time.',
  })
  .refine((v) => v.to !== previousStep(v.from) || v.reason, {
    path: ['reason'],
    message: 'Give a short reason.',
  });
export type ChangeStep = z.infer<typeof changeStepSchema>;

export const changeStepResultSchema = z.object({
  changed: z.number(),
  problems: z.array(z.object({ number: z.string(), message: z.string() })),
  /** Orders that moved, but need another look. */
  warnings: z.array(z.object({ number: z.string(), message: z.string() })),
});
export type ChangeStepResult = z.infer<typeof changeStepResultSchema>;

export const preparationSchema = z.object({
  date: dateSchema,
  slots: z.array(
    z.object({
      slotId: z.string(),
      zoneName: z.string(),
      slotName: z.string(),
      startMinute: z.number(),
      endMinute: z.number(),
      /** False while customers can still order or cancel, so the totals may change. */
      isFinal: z.boolean(),
      orders: z.number(),
      items: z.array(
        z.object({
          packId: z.string(),
          name: z.string(),
          size: z.number(),
          unit: productUnitSchema,
          total: z.number(),
          /** Not packed yet. */
          left: z.number(),
        }),
      ),
    }),
  ),
});
export type Preparation = z.infer<typeof preparationSchema>;

// ---- Refunds and replacements ----

export const refundRequestStatuses = ['PENDING', 'APPROVED', 'DECLINED'] as const;
export const refundRequestStatusSchema = z.enum(refundRequestStatuses);
export type RefundRequestStatus = z.infer<typeof refundRequestStatusSchema>;
export const refundRequestStatusLabels: Record<RefundRequestStatus, string> = {
  PENDING: 'Waiting for a decision',
  APPROVED: 'Approved',
  DECLINED: 'Declined',
};

export const createRefundRequestSchema = z.object({
  amountPaise: z
    .number('Enter an amount such as 20 or 20.50.')
    .int()
    .min(100, 'Enter ₹1 or more.')
    .max(100_000_000, 'This amount is too high.'),
  reason: reasonSchema,
  ticketId: z.string().min(1).optional(),
});
export type CreateRefundRequest = z.infer<typeof createRefundRequestSchema>;

export const declineRefundSchema = z.object({ reason: reasonSchema });

export const refundRequestSchema = z.object({
  id: z.string(),
  order: orderLinkSchema,
  ticket: orderLinkSchema.nullable(),
  customerName: z.string(),
  amountPaise: z.number(),
  reason: z.string(),
  status: refundRequestStatusSchema,
  requestedBy: z.string(),
  requestedAt: z.iso.datetime(),
  decidedBy: z.string().nullable(),
  decidedAt: z.iso.datetime().nullable(),
  decisionReason: z.string().nullable(),
});
export type RefundRequest = z.infer<typeof refundRequestSchema>;

export const createReplacementSchema = z.object({
  /** Made once per form, so pressing the button twice cannot send two replacements. */
  requestKey: z.uuid(),
  items: z.array(cartItemSchema).min(1, 'Choose at least one item.').max(30),
  date: dateSchema,
  slotId: z.string().min(1, 'Choose a delivery time.'),
  reason: reasonSchema,
  ticketId: z.string().min(1).optional(),
});
export type CreateReplacement = z.infer<typeof createReplacementSchema>;

// ---- Dashboard ----

const dayCounts = z.object({
  confirmed: z.number(),
  preparing: z.number(),
  packed: z.number(),
  delivered: z.number(),
});
const daySchema = dayCounts.extend({
  date: dateSchema,
  cancelled: z.number(),
  slots: z.array(
    dayCounts.extend({
      slotId: z.string(),
      zoneId: z.string(),
      zoneName: z.string(),
      slotName: z.string(),
      startMinute: z.number(),
    }),
  ),
});
export type DashboardDay = z.infer<typeof daySchema>;

export const dashboardSchema = z.object({
  today: daySchema,
  tomorrow: daySchema,
  awaitingPayment: z.number(),
  /** Due before today and still not marked delivered. */
  overdue: z.number(),
  openTickets: z.number(),
  urgentTickets: z.number(),
  refundRequests: z.number(),
  delayedRefunds: z.number(),
  balanceReturns: z.number(),
  /** Plan deliveries past their cutoff that have not been handled. */
  lateDeliveries: z.number(),
});
export type Dashboard = z.infer<typeof dashboardSchema>;

const MAX_RANGE_MS = 366 * 24 * 60 * 60_000;
export const salesRangeSchema = z
  .object({ from: dateSchema, to: dateSchema })
  .refine((v) => v.from <= v.to, { path: ['to'], message: 'The end must not be before the start.' })
  .refine((v) => Date.parse(v.to) - Date.parse(v.from) < MAX_RANGE_MS, {
    path: ['to'],
    message: 'Choose one year or less.',
  });
export type SalesRange = z.infer<typeof salesRangeSchema>;

export const salesSchema = z.object({
  from: dateSchema,
  to: dateSchema,
  payments: z.number(),
  salesPaise: z.number(),
  refunds: z.number(),
  refundsPaise: z.number(),
  netPaise: z.number(),
  /** Customers' own money, held for coming deliveries. It is not a sale. */
  balancesPaise: z.number(),
});
export type Sales = z.infer<typeof salesSchema>;

// ---- Customers ----

export const adminCustomerSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  orders: z.number(),
});
export type AdminCustomerSummary = z.infer<typeof adminCustomerSummarySchema>;

export const adminCustomerSchema = adminCustomerSummarySchema.extend({
  joinedAt: z.iso.datetime(),
  addresses: z.array(addressSchema),
  /** The newest ones. The order queue finds the rest. */
  recentOrders: z.array(adminOrderSummarySchema),
  tickets: z.array(ticketLinkSchema.extend({ createdAt: z.iso.datetime() })),
});
export type AdminCustomer = z.infer<typeof adminCustomerSchema>;
