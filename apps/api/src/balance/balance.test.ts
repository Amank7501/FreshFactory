import { expect, it } from 'vitest';
import { splitReturn } from './balance.js';

const payments = [
  { id: 'new', leftPaise: 15000 },
  { id: 'old', leftPaise: 10000 },
];
const parts = (amount: number) =>
  splitReturn(amount, payments).refunds.map((r) => [r.paymentId, r.amountPaise]);

it('returns to the newest payment first', () => {
  expect(parts(15000)).toEqual([['new', 15000]]);
  expect(parts(20000)).toEqual([
    ['new', 15000],
    ['old', 5000],
  ]);
});

it('never makes a part too small to refund', () => {
  expect(parts(15050)).toEqual([
    ['new', 14950],
    ['old', 100],
  ]);
});

it('leaves what does not fit for a bank transfer', () => {
  expect(splitReturn(26000, payments).transferPaise).toBe(1000);
  expect(splitReturn(500, [])).toEqual({ refunds: [], transferPaise: 500 });
});
