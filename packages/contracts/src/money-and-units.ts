import { z } from 'zod';

export const productUnits = ['ML', 'G', 'PIECE'] as const;
export const productUnitSchema = z.enum(productUnits);
export type ProductUnit = z.infer<typeof productUnitSchema>;

export const productUnitLabels: Record<ProductUnit, string> = {
  ML: 'Millilitres',
  G: 'Grams',
  PIECE: 'Pieces',
};

export function formatPaise(paise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
  }).format(paise / 100);
}

/** Reads rupees as text, so 62.10 becomes exactly 6210 with no rounding surprises. */
export function rupeesToPaise(rupees: string): number {
  const match = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(rupees.trim().replace(/^₹\s*/, ''));
  if (!match) return Number.NaN;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

/** Writes an amount such as 500 ml, 1.5 litres or 6 pieces. */
export function formatQuantity(amount: number, unit: ProductUnit): string {
  if (unit === 'PIECE') return `${amount} ${amount === 1 ? 'piece' : 'pieces'}`;
  if (amount < 1000) return `${amount} ${unit === 'ML' ? 'ml' : 'g'}`;
  const large = amount / 1000;
  return unit === 'G' ? `${large} kg` : `${large} ${large === 1 ? 'litre' : 'litres'}`;
}
