import { isDeepStrictEqual } from 'node:util';
import type { Prisma } from '../generated/prisma/client.js';

/** Picks only the fields that differ, for the audit log. Returns null when nothing changed. */
export function changedFields<T extends object>(
  current: T,
  next: Partial<T>,
): { before: Prisma.InputJsonObject; after: Prisma.InputJsonObject } | null {
  const keys = (Object.keys(next) as (keyof T)[]).filter(
    (key) => next[key] !== undefined && !isDeepStrictEqual(current[key], next[key]),
  );
  if (keys.length === 0) return null;
  const pick = (source: Partial<T>) =>
    Object.fromEntries(keys.map((key) => [key, source[key]])) as Prisma.InputJsonObject;
  return { before: pick(current), after: pick(next) };
}
