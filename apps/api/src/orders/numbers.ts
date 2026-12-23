import { randomInt } from 'node:crypto';

// No letters or digits that are easily confused when read aloud.
const CHARACTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Random, so a number does not reveal how many orders or tickets exist. */
export const newNumber = (prefix: string) =>
  `${prefix}-${Array.from({ length: 7 }, () => CHARACTERS[randomInt(CHARACTERS.length)]).join('')}`;
