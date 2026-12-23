import { describe, expect, it } from 'vitest';
import { addDays, businessDate, formatMinutes, timeToMinutes } from './business-time.js';
import { slotCutoff, slotProblem } from './delivery.js';
import { formatPaise, formatQuantity, rupeesToPaise } from './money-and-units.js';

const slot = {
  weekdays: [0, 1, 2, 3, 4, 5, 6],
  capacity: 2,
  cutoffDaysBefore: 1,
  cutoffMinute: 21 * 60,
  active: true,
};
const thursday = '2026-12-24';
const early = new Date('2026-12-20T00:00:00Z');
const check = (changes: Partial<Parameters<typeof slotProblem>[0]> = {}) =>
  slotProblem({ slot, date: thursday, now: early, booked: 0, ...changes });

describe('slotProblem', () => {
  it('closes exactly at 9 PM India time the day before', () => {
    expect(slotCutoff(slot, thursday).toISOString()).toBe('2026-12-23T15:30:00.000Z');
    expect(check({ now: new Date('2026-12-23T15:29:59.999Z') })).toBeNull();
    expect(check({ now: new Date('2026-12-23T15:30:00.000Z') })).toBe('CUTOFF_PASSED');
  });

  it('finds the previous day across a month and year', () => {
    expect(slotCutoff(slot, '2027-01-01').toISOString()).toBe('2026-12-31T15:30:00.000Z');
  });

  it('serves only the chosen weekdays', () => {
    expect(check({ slot: { ...slot, weekdays: [4] } })).toBeNull();
    expect(check({ slot: { ...slot, weekdays: [3, 5] } })).toBe('NOT_THAT_DAY');
  });

  it('is full at capacity, and an exception replaces that capacity', () => {
    expect(check({ booked: 1 })).toBeNull();
    expect(check({ booked: 2 })).toBe('FULL');
    expect(check({ booked: 2, exception: { closed: false, capacity: 3 } })).toBeNull();
    expect(check({ exception: { closed: false, capacity: 0 } })).toBe('FULL');
  });

  it('is closed when switched off or closed for the date', () => {
    expect(check({ slot: { ...slot, active: false } })).toBe('CLOSED');
    expect(check({ exception: { closed: true, capacity: null } })).toBe('CLOSED');
  });
});

describe('India dates', () => {
  it('changes day at midnight in India, not in UTC', () => {
    expect(businessDate(new Date('2026-12-23T18:29:59Z'))).toBe('2026-12-23');
    expect(businessDate(new Date('2026-12-23T18:30:00Z'))).toBe('2026-12-24');
  });
  it('adds days across a leap day', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });
  it('reads and writes times', () => {
    expect(timeToMinutes('06:30')).toBe(390);
    expect(timeToMinutes('24:00')).toBeNaN();
    expect([0, 390, 720, 1260].map(formatMinutes)).toEqual([
      '12:00 am',
      '6:30 am',
      '12:00 pm',
      '9:00 pm',
    ]);
  });
});

describe('money and quantities', () => {
  it.each([
    ['62', 6200],
    ['62.5', 6250],
    ['62.05', 6205],
    ['₹ 1.10', 110],
  ])('reads %s rupees', (text, paise) => expect(rupeesToPaise(text)).toBe(paise));
  it.each(['', '-5', '1.234', 'abc', '1,000'])('refuses "%s"', (text) => {
    expect(rupeesToPaise(text)).toBeNaN();
  });
  it('writes amounts', () => {
    expect([formatPaise(6200), formatPaise(6250)]).toEqual(['₹62', '₹62.50']);
    expect(formatQuantity(500, 'ML')).toBe('500 ml');
    expect(formatQuantity(1000, 'ML')).toBe('1 litre');
    expect(formatQuantity(1500, 'G')).toBe('1.5 kg');
    expect(formatQuantity(1, 'PIECE')).toBe('1 piece');
  });
});
