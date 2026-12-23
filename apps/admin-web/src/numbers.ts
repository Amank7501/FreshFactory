/** Turns a form value into a number. Empty text stays invalid instead of becoming 0. */
export const toNumber = (value: unknown): number =>
  typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
