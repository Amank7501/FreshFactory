import { describe, expect, it } from 'vitest';
import { changeStepSchema, salesRangeSchema } from './operations.js';
import { isCancellable, nextStep, previousStep, stepProblem } from './order-steps.js';
import { canReport } from './support.js';

const order = { cutoffAt: '2026-01-04T15:30:00Z', date: '2026-01-05' };

describe('preparation steps', () => {
  it('go one at a time and end at delivered', () => {
    expect(nextStep('CONFIRMED')).toBe('PREPARING');
    expect(nextStep('DELIVERED')).toBeNull();
    expect(nextStep('AWAITING_PAYMENT')).toBeNull();
    expect(previousStep('CONFIRMED')).toBeNull();
    expect(previousStep('CANCELLED')).toBeNull();
    expect(previousStep('DELIVERED')).toBe('PACKED');
  });

  it('start exactly at the cutoff', () => {
    const confirmed = { ...order, status: 'CONFIRMED' as const };
    expect(stepProblem(confirmed, new Date('2026-01-04T15:29:59Z'))).toContain('cutoff');
    expect(stepProblem(confirmed, new Date('2026-01-04T15:30:00Z'))).toBeNull();
  });

  it('allow delivery from midnight in India', () => {
    const packed = { ...order, status: 'PACKED' as const };
    expect(stepProblem(packed, new Date('2026-01-04T18:29:59Z'))).toContain('delivery date');
    expect(stepProblem(packed, new Date('2026-01-04T18:30:00Z'))).toBeNull();
  });

  it('need a reason only when going back', () => {
    const change = { orderIds: ['a'], from: 'PACKED', to: 'DELIVERED' };
    expect(changeStepSchema.safeParse(change).success).toBe(true);
    expect(changeStepSchema.safeParse({ ...change, to: 'PREPARING' }).success).toBe(false);
    const undo = { ...change, to: 'PREPARING', reason: 'Wrong order' };
    expect(changeStepSchema.safeParse(undo).success).toBe(true);
    expect(changeStepSchema.safeParse({ ...change, to: 'CONFIRMED' }).success).toBe(false);
  });

  it('cannot be cancelled once delivered', () => {
    expect(isCancellable('PACKED')).toBe(true);
    expect(isCancellable('DELIVERED')).toBe(false);
  });
});

it('problems can be reported through the last day in India', () => {
  const delivered = { wasConfirmed: true, date: '2026-01-05' };
  expect(canReport(delivered, 7, new Date('2026-01-12T18:29:59Z'))).toBe(true);
  expect(canReport(delivered, 7, new Date('2026-01-12T18:30:00Z'))).toBe(false);
  expect(canReport({ ...delivered, wasConfirmed: false }, 7, new Date('2026-01-05'))).toBe(false);
});

it('sales ranges run forwards and stay within a year', () => {
  const ok = (from: string, to: string) => salesRangeSchema.safeParse({ from, to }).success;
  expect(ok('2026-01-01', '2026-01-01')).toBe(true);
  expect(ok('2026-01-01', '2026-12-31')).toBe(true);
  expect(ok('2026-01-02', '2026-01-01')).toBe(false);
  expect(ok('2025-01-01', '2026-12-31')).toBe(false);
});
