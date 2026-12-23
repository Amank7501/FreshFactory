import { z } from 'zod';

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address.'));

/** Accepts common ways of writing an Indian mobile number and stores one format: +91XXXXXXXXXX. */
export const phoneSchema = z
  .string()
  .transform((value) => value.replace(/[\s()-]/g, '').replace(/^(\+91|91(?=\d{10}$)|0)/, ''))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit Indian mobile number.'))
  .transform((digits) => `+91${digits}`);

export const nameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a name.')
  .max(100, 'Use 100 characters or fewer.');

export const publicConfigSchema = z.object({
  googleLogin: z.boolean(),
  /** False until a payment provider is set up. */
  ordering: z.boolean(),
  /** Null while plans and adding money are switched off. */
  subscriptions: z
    .object({
      minTopUpPaise: z.number(),
      maxTopUpPaise: z.number(),
      maxBalancePaise: z.number(),
      maxPauseDays: z.number(),
      deliveryFeePaise: z.number(),
    })
    .nullable(),
  termsVersion: z.string(),
  support: z.object({
    /** Days after the delivery date in which a problem can be reported. */
    reportDays: z.number(),
    maxPhotos: z.number(),
    maxPhotoMb: z.number(),
  }),
});
export type PublicConfig = z.infer<typeof publicConfigSchema>;

export function listOf<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}
