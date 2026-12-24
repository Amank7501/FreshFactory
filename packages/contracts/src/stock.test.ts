import { describe, expect, it } from 'vitest';
import { countPacks, materialNeeded, planShortages, stockRangeSchema } from './stock.js';

describe('packs in stock', () => {
  const counts = {
    packs: 100,
    removed: 5,
    delivered: 20,
    promised: 30,
    status: 'RELEASED',
    useBy: '2026-03-10',
  };
  it('are free only when released, not expired and not promised', () => {
    expect(countPacks(counts, '2026-03-10')).toEqual({
      inStock: 75,
      promised: 30,
      free: 45,
      isExpired: false,
    });
    expect(countPacks(counts, '2026-03-11')).toMatchObject({ inStock: 75, free: 0 });
    for (const status of ['WAITING', 'HELD', 'REJECTED', 'RECALLED']) {
      expect(countPacks({ ...counts, status }, '2026-03-01').free).toBe(0);
    }
  });
});

describe('the production plan', () => {
  it('uses the packs that expire first, and never after their use-by date', () => {
    const days = [
      { date: '2026-03-01', needed: 4 },
      { date: '2026-03-02', needed: 4 },
      { date: '2026-03-03', needed: 4 },
    ];
    const stock = [
      { useBy: '2026-03-09', free: 3 },
      { useBy: '2026-03-01', free: 6 },
    ];
    expect(planShortages(days, stock)).toEqual([0, 1, 4]);
    expect(stock[0]!.free).toBe(3);
  });

  it('adds materials for the product and for its packs, rounded up once', () => {
    const lines = [
      { packId: null, quantity: 80_000 },
      { packId: 'half', quantity: 1500 },
    ];
    // 2.5 litres need 200 g, and five packs need 7.5 g.
    expect(materialNeeded(lines, 'ML', 2500, new Map([['half', 5]]))).toBe(208);
    expect(materialNeeded([{ packId: null, quantity: 1000 }], 'PIECE', 12, new Map())).toBe(12);
    expect(materialNeeded([{ packId: 'half', quantity: 1000 }], 'ML', 500, new Map())).toBe(0);
  });
});

it('a waste report covers at most 92 days', () => {
  const range = (from: string, to: string) => stockRangeSchema.safeParse({ from, to }).success;
  expect(range('2026-01-01', '2026-04-03')).toBe(true);
  expect(range('2026-01-01', '2026-04-04')).toBe(false);
  expect(range('2026-01-02', '2026-01-01')).toBe(false);
});
