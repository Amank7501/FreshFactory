import { z } from 'zod';
import { dateSchema } from './business-time.js';
import { productUnitSchema } from './money-and-units.js';

const text = (max: number) =>
  z.string().trim().max(max, `Use ${max} characters or fewer.`).default('');

// ---- What customers see ----

export const productImageSchema = z.object({
  id: z.string(),
  url: z.string(),
  alt: z.string(),
  width: z.number(),
  height: z.number(),
});
export type ProductImage = z.infer<typeof productImageSchema>;

/** Contains only what is safe to publish: no SKU, limit, draft or future price. */
export const publicProductSchema = z.object({
  slug: z.string(),
  name: z.string(),
  category: z.string(),
  description: z.string(),
  ingredients: z.string(),
  storage: z.string(),
  shelfLife: z.string(),
  unit: productUnitSchema,
  images: z.array(productImageSchema),
  packs: z.array(z.object({ id: z.string(), size: z.number(), pricePaise: z.number() })),
  /** Upcoming dates on which this product cannot be ordered. */
  unavailableDates: z.array(dateSchema),
});
export type PublicProduct = z.infer<typeof publicProductSchema>;

// ---- What staff manage ----

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(60, 'Use 60 characters or fewer.'),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
  active: z.boolean().default(true),
});
export type CategoryInput = z.infer<typeof categoryInputSchema>;
export const categorySchema = categoryInputSchema.extend({ id: z.string() });
export type Category = z.infer<typeof categorySchema>;

export const productStatuses = ['DRAFT', 'PUBLISHED', 'HIDDEN'] as const;
export const productStatusSchema = z.enum(productStatuses);
export type ProductStatus = z.infer<typeof productStatusSchema>;
export const productStatusLabels: Record<ProductStatus, string> = {
  DRAFT: 'Draft',
  PUBLISHED: 'Published',
  HIDDEN: 'Hidden',
};

export const productInputSchema = z.object({
  categoryId: z.string().min(1, 'Choose a category.'),
  name: z.string().trim().min(1, 'Enter a name.').max(100, 'Use 100 characters or fewer.'),
  description: text(2000),
  ingredients: text(1000),
  storage: text(1000),
  shelfLife: text(200),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
});
export type ProductInput = z.infer<typeof productInputSchema>;

/** The unit is fixed once chosen, because pack sizes and limits are counted in it. */
export const createProductSchema = productInputSchema.extend({ unit: productUnitSchema });
export type CreateProduct = z.infer<typeof createProductSchema>;

export const productStatusInputSchema = z.object({ status: productStatusSchema });

export const createVariantSchema = z.object({
  size: z.coerce
    .number('Enter a whole number.')
    .int('Enter a whole number.')
    .min(1, 'Enter a size above 0.')
    .max(100_000, 'This size is too large.'),
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,40}$/, 'Use 2 to 40 letters, numbers and dashes.'),
});
export type CreateVariant = z.infer<typeof createVariantSchema>;
export const variantActiveSchema = z.object({ active: z.boolean() });

export const createPriceSchema = z.object({
  pricePaise: z
    .number('Enter a price such as 62 or 62.50.')
    .int()
    .min(1, 'Enter a price above 0.')
    .max(10_000_000, 'This price is too high.'),
  /** Leave out to start now. */
  startsAt: z.iso.datetime({ offset: true, error: 'Choose a date and time.' }).nullish(),
});
export type CreatePrice = z.infer<typeof createPriceSchema>;

export const dailyLimitSchema = z.object({
  /** Counted in the product's unit across all pack sizes. Null means no limit. */
  limit: z
    .number('Enter a whole number.')
    .int('Enter a whole number.')
    .min(0, 'Enter 0 or more.')
    .max(1_000_000_000, 'This limit is too high.')
    .nullable(),
});
export type DailyLimit = z.infer<typeof dailyLimitSchema>;

export const imageAltSchema = z.object({
  alt: z.string().trim().min(1, 'Describe the photo.').max(200, 'Use 200 characters or fewer.'),
});

export const adminPriceSchema = z.object({
  id: z.string(),
  pricePaise: z.number(),
  startsAt: z.iso.datetime(),
});

export const adminProductSchema = createProductSchema.extend({
  id: z.string(),
  slug: z.string(),
  status: productStatusSchema,
  dailyLimit: z.number().nullable(),
  /** Milk used per litre, kilogram or piece, in millilitres. */
  milkMlPerMeasure: z.number().nullable(),
  dateLimits: z.array(z.object({ date: dateSchema, limit: z.number() })),
  images: z.array(productImageSchema),
  variants: z.array(
    z.object({
      id: z.string(),
      size: z.number(),
      sku: z.string(),
      active: z.boolean(),
      currentPricePaise: z.number().nullable(),
      /** Newest start time first, including future prices. */
      prices: z.array(adminPriceSchema),
    }),
  ),
});
export type AdminProduct = z.infer<typeof adminProductSchema>;
