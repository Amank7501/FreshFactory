import { z } from 'zod';
import { nameSchema, phoneSchema } from './common.js';

export const customerSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  phone: z.string().nullable(),
  /** True once the current version of the terms has been accepted. */
  termsAccepted: z.boolean(),
});
export type Customer = z.infer<typeof customerSchema>;

export const updateCustomerSchema = z.object({ name: nameSchema, phone: phoneSchema });
export type UpdateCustomer = z.infer<typeof updateCustomerSchema>;

export const acceptTermsSchema = z.object({ termsVersion: z.string().min(1) });

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .nullish()
    .transform((value) => value || null);

export const addressInputSchema = z.object({
  recipientName: nameSchema,
  phone: phoneSchema,
  line1: z.string().trim().min(1, 'Enter the flat, house or building.').max(200),
  line2: optionalText(200),
  landmark: optionalText(200),
  city: z.string().trim().min(1, 'Enter the city.').max(100),
  pincode: z
    .string()
    .trim()
    .regex(/^[1-9]\d{5}$/, 'Enter a 6-digit pincode.'),
  deliveryNotes: optionalText(300),
  isDefault: z.boolean().default(false),
});
export type AddressInput = z.infer<typeof addressInputSchema>;

export const addressSchema = z.object({
  id: z.string(),
  recipientName: z.string(),
  phone: z.string(),
  line1: z.string(),
  line2: z.string().nullable(),
  landmark: z.string().nullable(),
  city: z.string(),
  pincode: z.string(),
  deliveryNotes: z.string().nullable(),
  isDefault: z.boolean(),
});
export type Address = z.infer<typeof addressSchema>;
