import { parseDecimal } from '@freshfactory/contracts';

/** Reads a decimal from a form. Empty text means not known. */
export const decimalOrNull = (value: unknown, places: number): number | null =>
  typeof value === 'string' && value.trim() !== '' ? parseDecimal(value, places) : null;

/** Turns a form value into a number. Empty text stays invalid instead of becoming 0. */
export const toNumber = (value: unknown): number =>
  typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
