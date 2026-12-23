import { z } from 'zod';
import { addDays, businessDate } from './business-time.js';

export const ticketTypes = [
  'MISSING_ITEM',
  'DAMAGED',
  'QUALITY',
  'NOT_DELIVERED',
  'PAYMENT',
  'OTHER',
] as const;
export const ticketTypeSchema = z.enum(ticketTypes, 'Choose what went wrong.');
export type TicketType = z.infer<typeof ticketTypeSchema>;
export const ticketTypeLabels: Record<TicketType, string> = {
  MISSING_ITEM: 'Something is missing',
  DAMAGED: 'Something is damaged',
  QUALITY: 'Taste, smell or quality',
  NOT_DELIVERED: 'Late or not delivered',
  PAYMENT: 'Payment or refund',
  OTHER: 'Something else',
};

export const ticketStatuses = ['OPEN', 'IN_PROGRESS', 'SOLVED'] as const;
export const ticketStatusSchema = z.enum(ticketStatuses);
export type TicketStatus = z.infer<typeof ticketStatusSchema>;
export const ticketStatusLabels: Record<TicketStatus, string> = {
  OPEN: 'Open',
  IN_PROGRESS: 'In progress',
  SOLVED: 'Solved',
};

export const ticketLinkSchema = z.object({
  id: z.string(),
  number: z.string(),
  status: ticketStatusSchema,
});

/** The one rule for how long a problem can be reported. Dates are in the business timezone. */
export function canReport(
  order: { wasConfirmed: boolean; date: string },
  reportDays: number,
  now: Date,
): boolean {
  return order.wasConfirmed && businessDate(now) <= addDays(order.date, reportDays);
}

const messageText = z
  .string()
  .trim()
  .min(3, 'Write a little more.')
  .max(2000, 'Use 2000 characters or fewer.');

export const createTicketSchema = z.object({
  orderId: z.string().min(1),
  type: ticketTypeSchema,
  text: messageText,
});
export type CreateTicket = z.infer<typeof createTicketSchema>;

export const ticketMessageInputSchema = z.object({ text: messageText });
export type TicketMessageInput = z.infer<typeof ticketMessageInputSchema>;

const ticketBase = z.object({
  id: z.string(),
  number: z.string(),
  order: z.object({ id: z.string(), number: z.string() }),
  type: ticketTypeSchema,
  status: ticketStatusSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

const photoSchema = z.object({ id: z.string(), width: z.number(), height: z.number() });

// ---- What customers see ----

export const ticketSummarySchema = ticketBase;
export type TicketSummary = z.infer<typeof ticketSummarySchema>;

export const refundStatuses = ['PENDING', 'COMPLETED', 'FAILED'] as const;
export type RefundStatus = (typeof refundStatuses)[number];

export const refundSchema = z.object({
  id: z.string(),
  amountPaise: z.number(),
  status: z.enum(refundStatuses),
  /** True when the money went to the customer's balance instead of the bank. */
  toBalance: z.boolean(),
});
export type Refund = z.infer<typeof refundSchema>;

export const ticketSchema = ticketBase.extend({
  messages: z.array(
    z.object({
      id: z.string(),
      from: z.enum(['CUSTOMER', 'SUPPORT']),
      text: z.string(),
      at: z.iso.datetime(),
    }),
  ),
  photos: z.array(photoSchema),
  /** Every refund on the order, so the customer sees the money here too. */
  refunds: z.array(refundSchema),
  /** Written by staff when the ticket is solved. */
  result: z.string().nullable(),
  /** On a solved ticket, a reply opens it again. */
  canReply: z.boolean(),
  canAddPhoto: z.boolean(),
});
export type Ticket = z.infer<typeof ticketSchema>;

// ---- What staff see ----

export const adminTicketSummarySchema = ticketBase.extend({
  urgent: z.boolean(),
  customerName: z.string(),
  ownerName: z.string().nullable(),
});
export type AdminTicketSummary = z.infer<typeof adminTicketSummarySchema>;

export const adminTicketSchema = adminTicketSummarySchema.extend({
  /** Sent back with a change, so two people cannot overwrite each other. */
  version: z.number(),
  ownerId: z.string().nullable(),
  customerId: z.string(),
  messages: z.array(
    z.object({
      id: z.string(),
      from: z.enum(['CUSTOMER', 'STAFF', 'NOTE']),
      staffName: z.string().nullable(),
      text: z.string(),
      at: z.iso.datetime(),
    }),
  ),
  photos: z.array(photoSchema),
  result: z.string().nullable(),
});
export type AdminTicket = z.infer<typeof adminTicketSchema>;

export const ticketOwnersSchema = z.object({
  items: z.array(z.object({ id: z.string(), name: z.string() })),
});

export const adminTicketMessageSchema = ticketMessageInputSchema.extend({
  /** A note is seen by staff only. */
  isNote: z.boolean(),
});
export type AdminTicketMessage = z.infer<typeof adminTicketMessageSchema>;

const version = z.number().int().min(1);
export const updateTicketSchema = z.object({
  version,
  /** Null removes the owner. */
  ownerId: z.string().min(1).nullable().optional(),
  status: z.enum(['OPEN', 'IN_PROGRESS']).optional(),
});
export type UpdateTicket = z.infer<typeof updateTicketSchema>;

export const solveTicketSchema = z.object({ version, result: messageText });
export type SolveTicket = z.infer<typeof solveTicketSchema>;

const whole = (min: number, max: number) =>
  z.coerce
    .number('Enter a whole number.')
    .int('Enter a whole number.')
    .min(min, `Enter ${min} or more.`)
    .max(max, `Enter ${max} or less.`);

export const supportSettingsSchema = z.object({
  reportDays: whole(0, 60),
  reopenDays: whole(0, 60),
  maxPhotos: whole(0, 10),
  maxPhotoMb: whole(1, 8),
  /** Counted from when the ticket was solved. */
  photoRetentionDays: whole(1, 3650),
});
export type SupportSettings = z.infer<typeof supportSettingsSchema>;
