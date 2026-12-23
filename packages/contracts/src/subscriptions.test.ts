import { describe, expect, it } from 'vitest';
import {
  formatWeekdays,
  isPlanDate,
  milkNeeded,
  pauseSchema,
  subscriptionSettingsSchema,
} from './subscriptions.js';

describe('plan dates', () => {
  const plan = { weekdays: [1, 3], startDate: '2026-02-25', pausedFrom: null, resumeOn: null };
  const dates = ['2026-02-23', '2026-02-25', '2026-02-26', '2026-03-02', '2026-03-04'];

  it('follow the chosen days from the start date, across months', () => {
    expect(dates.filter((d) => isPlanDate(plan, d))).toEqual([
      '2026-02-25',
      '2026-03-02',
      '2026-03-04',
    ]);
  });

  it('leave out a pause, but not the date deliveries start again', () => {
    const paused = { ...plan, pausedFrom: '2026-02-26', resumeOn: '2026-03-04' };
    expect(dates.filter((d) => isPlanDate(paused, d))).toEqual(['2026-02-25', '2026-03-04']);
  });
});

describe('milk needed', () => {
  it('adds the buffer and rounds up to a whole millilitre', () => {
    expect(milkNeeded(2000, 'ML', 1000, 5)).toBe(2100);
    expect(milkNeeded(500, 'G', 6000, 0)).toBe(3000);
    expect(milkNeeded(12, 'PIECE', 250, 10)).toBe(3300);
    expect(milkNeeded(1, 'ML', 1001, 0)).toBe(2);
  });
  it('has no rounding surprises', () => expect(milkNeeded(1000, 'ML', 1000, 10)).toBe(1100));
});

it('weekdays read from Monday', () => {
  expect(formatWeekdays([0, 1, 5])).toBe('Mon, Fri, Sun');
  expect(formatWeekdays([0, 1, 2, 3, 4, 5, 6])).toBe('Every day');
});

it('a pause must end after it starts, and settings must fit together', () => {
  expect(pauseSchema.safeParse({ from: '2026-01-02', until: '2026-01-02' }).success).toBe(false);
  const settings = {
    minTopUpPaise: 10000,
    maxTopUpPaise: 500000,
    maxBalancePaise: 1000000,
    lowBalanceDeliveries: 3,
    maxMissed: 3,
    maxPauseDays: 60,
    bufferPercent: 5,
  };
  expect(subscriptionSettingsSchema.safeParse(settings).success).toBe(true);
  const wrong = { ...settings, maxBalancePaise: 400000 };
  expect(subscriptionSettingsSchema.safeParse(wrong).success).toBe(false);
});
