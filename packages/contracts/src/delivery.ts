import { z } from 'zod';
import { addDays, businessInstant, dateSchema, weekdayOf } from './business-time.js';

export const pincodeSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d{5}$/, 'Enter a 6-digit pincode.');

// ---- What customers see ----

export const serviceabilitySchema = z.object({ pincode: z.string(), served: z.boolean() });

export const slotReasons = ['NOT_THAT_DAY', 'CLOSED', 'CUTOFF_PASSED', 'FULL'] as const;
export const slotReasonSchema = z.enum(slotReasons);
export type SlotReason = z.infer<typeof slotReasonSchema>;

export const deliveryOptionsSchema = z.object({
  pincode: z.string(),
  served: z.boolean(),
  dates: z.array(
    z.object({
      date: dateSchema,
      slots: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          startMinute: z.number(),
          endMinute: z.number(),
          cutoffAt: z.iso.datetime(),
          /** Null when the slot is open. */
          reason: slotReasonSchema.nullable(),
        }),
      ),
    }),
  ),
});
export type DeliveryOptions = z.infer<typeof deliveryOptionsSchema>;

// ---- What staff manage ----

export const zoneInputSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(80, 'Use 80 characters or fewer.'),
  active: z.boolean(),
  pincodes: z
    .array(pincodeSchema)
    .max(500, 'Use 500 pincodes or fewer.')
    .transform((list) => [...new Set(list)].sort()),
});
export type ZoneInput = z.infer<typeof zoneInputSchema>;

const minute = z.number('Enter a time.').int().min(0).max(1439);
const capacity = z
  .number('Enter a whole number.')
  .int('Enter a whole number.')
  .min(0, 'Enter 0 or more.')
  .max(100_000, 'This capacity is too high.');

export const slotInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter a name.').max(40, 'Use 40 characters or fewer.'),
    startMinute: minute,
    endMinute: minute,
    weekdays: z
      .array(z.number().int().min(0).max(6))
      .min(1, 'Choose at least one day.')
      .transform((days) => [...new Set(days)].sort()),
    capacity,
    /** Orders close this many days before delivery. At least one, because orders are placed ahead. */
    cutoffDaysBefore: z
      .number('Enter a whole number.')
      .int()
      .min(1, 'Enter 1 or more.')
      .max(7, 'Enter 7 or less.'),
    cutoffMinute: minute,
    active: z.boolean(),
  })
  .refine((slot) => slot.endMinute > slot.startMinute, {
    path: ['endMinute'],
    message: 'The end must be after the start.',
  });
export type SlotInput = z.infer<typeof slotInputSchema>;

/** Closes the slot on one date, or gives it a different capacity. */
export const slotExceptionInputSchema = z
  .object({ closed: z.boolean(), capacity: capacity.nullable() })
  .refine((v) => v.closed !== (v.capacity !== null), {
    path: ['capacity'],
    message: 'Close the slot or enter a capacity.',
  });
export type SlotExceptionInput = z.infer<typeof slotExceptionInputSchema>;

export const adminSlotSchema = z.object({
  id: z.string(),
  name: z.string(),
  startMinute: z.number(),
  endMinute: z.number(),
  weekdays: z.array(z.number()),
  capacity: z.number(),
  cutoffDaysBefore: z.number(),
  cutoffMinute: z.number(),
  active: z.boolean(),
  exceptions: z.array(
    z.object({ date: dateSchema, closed: z.boolean(), capacity: z.number().nullable() }),
  ),
});
export type AdminSlot = z.infer<typeof adminSlotSchema>;

export const adminZoneSchema = z.object({
  id: z.string(),
  name: z.string(),
  active: z.boolean(),
  pincodes: z.array(z.string()),
  slots: z.array(adminSlotSchema),
});
export type AdminZone = z.infer<typeof adminZoneSchema>;

export const deliverySettingsSchema = z.object({
  bookingWindowDays: z.coerce
    .number('Enter a whole number.')
    .int('Enter a whole number.')
    .min(1, 'Enter 1 or more.')
    .max(30, 'Enter 30 or less.'),
});
export type DeliverySettings = z.infer<typeof deliverySettingsSchema>;

// ---- The one rule for whether a slot can be booked ----

export function slotCutoff(
  slot: Pick<SlotInput, 'cutoffDaysBefore' | 'cutoffMinute'>,
  date: string,
): Date {
  return businessInstant(addDays(date, -slot.cutoffDaysBefore), slot.cutoffMinute);
}

/** Returns why a slot cannot be booked on a date, or null when it is open. */
export function slotProblem(input: {
  slot: Pick<SlotInput, 'weekdays' | 'capacity' | 'cutoffDaysBefore' | 'cutoffMinute' | 'active'>;
  exception?: SlotExceptionInput;
  date: string;
  now: Date;
  /** Orders already holding a place. */
  booked: number;
}): SlotReason | null {
  const { slot, exception, date, now, booked } = input;
  if (!slot.weekdays.includes(weekdayOf(date))) return 'NOT_THAT_DAY';
  if (!slot.active || exception?.closed) return 'CLOSED';
  if (now >= slotCutoff(slot, date)) return 'CUTOFF_PASSED';
  if (booked >= (exception?.capacity ?? slot.capacity)) return 'FULL';
  return null;
}
