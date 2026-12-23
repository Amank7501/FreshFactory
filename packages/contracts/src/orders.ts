import { z } from 'zod';
import { dateSchema } from './business-time.js';
import { productImageSchema } from './catalogue.js';
import { addressSchema } from './customer.js';
import { productUnitSchema } from './money-and-units.js';
import { reasonSchema } from './staff.js';
import { ticketLinkSchema, refundSchema } from './support.js';

// ---- Cart ----

export const cartItemSchema = z.object({
  packId: z.string().min(1).max(100),
  quantity: z.number().int().min(1).max(1000),
});
export type CartItem = z.infer<typeof cartItemSchema>;

const cartItemsSchema = z
  .array(cartItemSchema)
  .min(1, 'Your cart is empty.')
  .max(30, 'Order 30 different items or fewer.')
  .refine((items) => new Set(items.map((i) => i.packId)).size === items.length, {
    message: 'Each item can be listed once.',
  });

/** With a date, the answer also covers what is left for that day. */
export const quoteInputSchema = z.object({ items: cartItemsSchema, date: dateSchema.optional() });
export type QuoteInput = z.infer<typeof quoteInputSchema>;

export const lineProblems = ['UNAVAILABLE', 'TOO_MANY', 'NOT_ON_DATE', 'NOT_ENOUGH'] as const;
export type LineProblem = (typeof lineProblems)[number];
export const lineProblemLabels: Record<LineProblem, string> = {
  UNAVAILABLE: 'No longer available',
  TOO_MANY: 'More than one order can include',
  NOT_ON_DATE: 'Not available on this date',
  NOT_ENOUGH: 'Not enough left for this date',
};

export const quoteSchema = z.object({
  lines: z.array(
    z.object({
      packId: z.string(),
      quantity: z.number(),
      /** Null when the product can no longer be bought. */
      product: z
        .object({
          name: z.string(),
          slug: z.string(),
          size: z.number(),
          unit: productUnitSchema,
          image: productImageSchema.nullable(),
          pricePaise: z.number(),
        })
        .nullable(),
      totalPaise: z.number(),
      problem: z.enum(lineProblems).nullable(),
    }),
  ),
  subtotalPaise: z.number(),
  deliveryFeePaise: z.number(),
  totalPaise: z.number(),
  minOrderPaise: z.number(),
  maxQuantity: z.number(),
  /** True when every line can be bought and the minimum is reached. */
  canOrder: z.boolean(),
});
export type Quote = z.infer<typeof quoteSchema>;

// ---- Orders ----

export const orderStatuses = [
  'AWAITING_PAYMENT',
  'CONFIRMED',
  'PREPARING',
  'PACKED',
  'DELIVERED',
  'EXPIRED',
  'CANCELLED',
] as const;
export const orderStatusSchema = z.enum(orderStatuses);
export type OrderStatus = z.infer<typeof orderStatusSchema>;
export const orderStatusLabels: Record<OrderStatus, string> = {
  AWAITING_PAYMENT: 'Awaiting payment',
  CONFIRMED: 'Confirmed',
  PREPARING: 'Preparing',
  PACKED: 'Packed',
  DELIVERED: 'Delivered',
  EXPIRED: 'Expired',
  CANCELLED: 'Cancelled',
};

export const paymentStatuses = ['PENDING', 'PAID', 'FAILED'] as const;
export type PaymentStatus = (typeof paymentStatuses)[number];
export const paymentStatusLabels: Record<PaymentStatus, string> = {
  PENDING: 'Not paid',
  PAID: 'Paid',
  FAILED: 'Payment failed',
};

export const orderEventLabels = {
  PLACED: 'Order placed',
  FROM_PLAN: 'Ordered from the plan, paid from the balance',
  CONFIRMED: 'Payment received, order confirmed',
  EXPIRED: 'Not paid in time',
  REPLACED: 'Replaced by a newer order',
  CANCELLED: 'Order cancelled',
  LATE_PAYMENT: 'Payment arrived too late',
  PREPARING: 'Preparation started',
  PACKED: 'Order packed',
  DELIVERED: 'Order delivered',
  STEP_UNDONE: 'Status corrected',
  REFUND_STARTED: 'Refund started',
  REFUND_COMPLETED: 'Refund completed',
  RETURNED_TO_BALANCE: 'Money returned to the balance',
  REPLACEMENT_PLACED: 'Free replacement arranged',
  REPLACEMENT_SENT: 'Free replacement ordered',
} as const;
export const orderEventTypes = Object.keys(orderEventLabels) as OrderEventType[];
export type OrderEventType = keyof typeof orderEventLabels;

export const orderLinkSchema = z.object({ id: z.string(), number: z.string() });
export type OrderLink = z.infer<typeof orderLinkSchema>;

export const placeOrderSchema = z.object({
  /** Made once per checkout, so pressing Pay twice cannot create two orders. */
  checkoutKey: z.uuid(),
  items: cartItemsSchema,
  addressId: z.string().min(1, 'Choose an address.'),
  date: dateSchema,
  slotId: z.string().min(1, 'Choose a delivery time.'),
  /** The total the customer saw. A different total is refused instead of charged. */
  expectedTotalPaise: z.number().int().min(0),
});
export type PlaceOrder = z.infer<typeof placeOrderSchema>;

export const orderAddressSchema = addressSchema.omit({ id: true, isDefault: true });
export type OrderAddress = z.infer<typeof orderAddressSchema>;

export const orderSchema = z.object({
  id: z.string(),
  number: z.string(),
  status: orderStatusSchema,
  placedAt: z.iso.datetime(),
  payBy: z.iso.datetime(),
  date: dateSchema,
  slotName: z.string(),
  startMinute: z.number(),
  endMinute: z.number(),
  cutoffAt: z.iso.datetime(),
  address: orderAddressSchema,
  items: z.array(
    z.object({
      packId: z.string(),
      name: z.string(),
      size: z.number(),
      unit: productUnitSchema,
      quantity: z.number(),
      pricePaise: z.number(),
    }),
  ),
  subtotalPaise: z.number(),
  deliveryFeePaise: z.number(),
  totalPaise: z.number(),
  paymentStatus: z.enum(paymentStatuses),
  /** Set when the order came from a plan and was paid from the balance. */
  subscriptionId: z.string().nullable(),
  refunds: z.array(refundSchema),
  /** Set when this order is a free replacement for another one. */
  replacementFor: orderLinkSchema.nullable(),
  replacements: z.array(orderLinkSchema),
  tickets: z.array(ticketLinkSchema),
  events: z.array(
    z.object({
      type: z.enum(orderEventTypes as [OrderEventType, ...OrderEventType[]]),
      at: z.iso.datetime(),
    }),
  ),
  canPay: z.boolean(),
  canCancel: z.boolean(),
});
export type Order = z.infer<typeof orderSchema>;

// ---- Payment ----

/** What the browser needs to open the payment window. */
export const paymentStartSchema = z.discriminatedUnion('provider', [
  z.object({ provider: z.literal('test') }),
  z.object({
    provider: z.literal('razorpay'),
    keyId: z.string(),
    gatewayOrderId: z.string(),
    amountPaise: z.number(),
    secondsLeft: z.number(),
  }),
]);
export type PaymentStart = z.infer<typeof paymentStartSchema>;

/** Sent after the payment window closes. Without a result, the server simply checks again. */
export const verifyPaymentSchema = z.object({
  result: z
    .object({ paymentId: z.string().min(1).max(100), signature: z.string().min(1).max(200) })
    .optional(),
});
export type VerifyPayment = z.infer<typeof verifyPaymentSchema>;

export const testPaymentSchema = z.object({ outcome: z.enum(['success', 'failure', 'delay']) });
export type TestPayment = z.infer<typeof testPaymentSchema>;

// ---- Messages ----

export const notificationSchema = z.object({
  id: z.string(),
  /** What the message is about. With none of these, it is about the balance. */
  orderId: z.string().nullable(),
  ticketId: z.string().nullable(),
  subscriptionId: z.string().nullable(),
  title: z.string(),
  text: z.string(),
  createdAt: z.iso.datetime(),
  read: z.boolean(),
});
export type Notification = z.infer<typeof notificationSchema>;

// ---- Staff ----

export const adminOrderSummarySchema = orderSchema
  .pick({ id: true, number: true, status: true, placedAt: true, date: true, slotName: true })
  .extend({ totalPaise: z.number(), customerName: z.string(), zoneName: z.string() });
export type AdminOrderSummary = z.infer<typeof adminOrderSummarySchema>;

export const adminOrderSchema = orderSchema.omit({ events: true, refunds: true }).extend({
  zoneName: z.string(),
  customer: z.object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    phone: z.string().nullable(),
  }),
  paymentReference: z.string().nullable(),
  paidAt: z.iso.datetime().nullable(),
  refunds: z.array(
    orderSchema.shape.refunds.element.extend({
      reference: z.string().nullable(),
      lastError: z.string().nullable(),
    }),
  ),
  /** What is left of the payment after every refund so far. */
  refundablePaise: z.number(),
  pendingRefundRequest: z.object({ id: z.string(), amountPaise: z.number() }).nullable(),
  events: z.array(
    orderSchema.shape.events.element.extend({
      /** Null for customers and automatic changes. */
      staffName: z.string().nullable(),
      reason: z.string().nullable(),
    }),
  ),
});
export type AdminOrder = z.infer<typeof adminOrderSchema>;

export const cancelOrderSchema = z.object({ reason: reasonSchema });

const paise = z
  .number('Enter an amount such as 20 or 20.50.')
  .int()
  .min(0, 'Enter 0 or more.')
  .max(10_000_000, 'This amount is too high.');
const whole = (min: number, max: number) =>
  z.coerce
    .number('Enter a whole number.')
    .int('Enter a whole number.')
    .min(min, `Enter ${min} or more.`)
    .max(max, `Enter ${max} or less.`);

export const orderSettingsSchema = z.object({
  deliveryFeePaise: paise,
  minOrderPaise: paise,
  /** How long a place is held for an unpaid order. */
  paymentMinutes: whole(5, 60),
  maxQuantity: whole(1, 1000),
});
export type OrderSettings = z.infer<typeof orderSettingsSchema>;
