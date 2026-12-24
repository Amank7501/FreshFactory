import { describe, expect, it } from 'vitest';
import {
  acceptProblems,
  collectionSettingsSchema,
  milkAmount,
  milkRangeSchema,
  parseDecimal,
  paymentDetailsSchema,
  rateOn,
  ratePerLitre,
} from './farmers.js';

const rate = {
  basePaise: 4000,
  standardFat: 400,
  standardSnf: 850,
  fatStepPaise: 50,
  snfStepPaise: 30,
};
const limits = {
  maxTemperature: 80,
  minFat: 320,
  maxFat: 800,
  minSnf: 830,
  maxSnf: 950,
  periodDays: 10,
  documentWarningDays: 30,
};

describe('what milk is worth', () => {
  it('goes up and down with fat and SNF', () => {
    expect(ratePerLitre(rate, 420, 840)).toBe(4070);
    expect(milkAmount(10_000, 4070)).toBe(40_700);
    expect(ratePerLitre(rate, 400, 850)).toBe(4000);
    expect(ratePerLitre(rate, 380, 830)).toBe(3840);
  });
  it('is one price when both steps are zero', () => {
    const flat = { ...rate, fatStepPaise: 0, snfStepPaise: 0 };
    expect(ratePerLitre(flat, 300, 700)).toBe(4000);
    expect(ratePerLitre(flat, 700, 950)).toBe(4000);
  });
  it('rounds the price first and is never negative', () => {
    expect(ratePerLitre(rate, 401, 850)).toBe(4005);
    expect(ratePerLitre({ ...rate, fatStepPaise: 5 }, 401, 850)).toBe(4001);
    expect(ratePerLitre({ ...rate, basePaise: 100 }, 0, 850)).toBe(0);
    expect(milkAmount(12_345, 4070)).toBe(50_244);
    expect(milkAmount(500, 4001)).toBe(2001);
  });
  it('uses the latest rate that has started', () => {
    const rates = ['2026-01-10', '2026-02-01', '2026-01-01'].map((startsOn) => ({ startsOn }));
    expect(rateOn(rates, '2026-01-31')?.startsOn).toBe('2026-01-10');
    expect(rateOn(rates, '2026-02-01')?.startsOn).toBe('2026-02-01');
    expect(rateOn(rates, '2025-12-31')).toBeUndefined();
  });
});

describe('accepting milk', () => {
  it('allows readings exactly on the limits', () => {
    expect(acceptProblems({ temperature: 80, fat: 320, snf: 950 }, limits)).toEqual([]);
  });
  it('names every reading that is missing or outside', () => {
    expect(acceptProblems({ temperature: 81, fat: 319, snf: null }, limits)).toEqual([
      'The temperature is 8.1 °C. The limit is 8 °C.',
      'Fat is 3.19%. It must be 3.2% to 8%.',
      'SNF is missing.',
    ]);
  });
  it('is impossible before the limits are set', () => {
    const none = { maxTemperature: null, minFat: null, maxFat: null, minSnf: null, maxSnf: null };
    const unset = { ...limits, ...none };
    expect(collectionSettingsSchema.safeParse(unset).success).toBe(true);
    expect(acceptProblems({ temperature: 40, fat: 400, snf: 850 }, unset)).toHaveLength(1);
    expect(collectionSettingsSchema.safeParse({ ...limits, minFat: null }).success).toBe(false);
    expect(collectionSettingsSchema.safeParse({ ...limits, maxFat: 300 }).success).toBe(false);
  });
});

it.each([
  ['4.2', 2, 420],
  ['4.20', 2, 420],
  ['4.25', 2, 425],
  ['12.5', 3, 12_500],
  ['7', 1, 70],
  ['4.255', 2, Number.NaN],
  ['-1', 2, Number.NaN],
  ['', 2, Number.NaN],
  ['4,2', 2, Number.NaN],
])('reads %s with %i places', (text, places, result) => {
  expect(parseDecimal(text, places)).toBe(result);
});

it('checks payment details', () => {
  const bank = { method: 'BANK', accountName: 'Ravi', accountNumber: '1234 5678 9012' };
  expect(paymentDetailsSchema.parse({ ...bank, ifsc: 'abcd0123456' })).toMatchObject({
    accountNumber: '123456789012',
    ifsc: 'ABCD0123456',
  });
  expect(paymentDetailsSchema.safeParse({ ...bank, ifsc: 'ABCD1123456' }).success).toBe(false);
  expect(paymentDetailsSchema.safeParse({ method: 'UPI', upiId: 'ravi@bank' }).success).toBe(true);
  expect(paymentDetailsSchema.safeParse({ method: 'UPI', upiId: 'ravi' }).success).toBe(false);
});

it('limits a period to 92 days', () => {
  expect(milkRangeSchema.safeParse({ from: '2026-01-01', to: '2026-04-02' }).success).toBe(true);
  expect(milkRangeSchema.safeParse({ from: '2026-01-01', to: '2026-04-03' }).success).toBe(false);
});
