import type { Prisma } from '../generated/prisma/client.js';

/** Finds people by part of their name, email or phone number, however the phone is written. */
export function customerMatches(search: string): Prisma.CustomerWhereInput {
  const digits = search.replace(/[\s()+-]/g, '').replace(/^0/, '');
  return {
    OR: [
      { name: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
      ...(/^\d{4,}$/.test(digits) ? [{ phone: { contains: digits } }] : []),
    ],
  };
}
