import { describe, expect, it } from 'vitest';
import {
  addResultSchema,
  createTestSchema,
  formatLimits,
  formatMeasure,
  isWithin,
  lastUseBy,
  parseMeasure,
  releaseChecks,
  testProblems,
  type ReleaseFacts,
} from './quality.js';

const rule = {
  minHeatTemperature: 700,
  minHoldSeconds: 20,
  maxCoolTemperature: 50,
  shelfLifeDays: 3,
};
const facts: ReleaseFacts = {
  today: '2026-05-01',
  milk: [{ number: 'M-1', status: 'ACCEPTED', usedMl: 1000, quantityMl: 1000, failedTests: [] }],
  process: { date: '2026-05-01', heatTemperature: 700, holdSeconds: 20, coolTemperature: 50 },
  licenceExpiresOn: '2026-05-01',
  rule,
  testProblems: [],
  packedOn: '2026-05-01',
  useBy: '2026-05-04',
  recalls: [],
};
const problems = (change: Partial<ReleaseFacts>) =>
  releaseChecks({ ...facts, ...change }).flatMap((check) => check.problems);

describe('measures', () => {
  it('are exact and may be below zero', () => {
    expect(parseMeasure('4.25')).toBe(4250);
    expect(parseMeasure(' -0.54 ')).toBe(-540);
    expect(parseMeasure('1.2345')).toBeNaN();
    expect(parseMeasure('--1')).toBeNaN();
    expect(formatMeasure(-540, '°C')).toBe('-0.54 °C');
  });

  it('are compared with limits that include their own edges', () => {
    const limits = { min: -550, max: -520, unit: '°C' };
    expect([-551, -550, -520, -519].map((v) => isWithin(limits, v))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(formatLimits(limits)).toBe('-0.55 to -0.52 °C');
    expect(formatLimits({ min: null, max: 10_000, unit: '' })).toBe('at most 10');
  });
});

describe('testProblems', () => {
  const test = { id: 't', name: 'Acidity', kind: 'NUMBER', min: null, max: 150 } as const;
  const result = (value: number, passed = true, testId = 't') => ({
    testId,
    name: testId === 't' ? 'Acidity' : 'Smell',
    value,
    passed,
  });

  it('needs each required test, and counts its newest result', () => {
    expect(testProblems([test], [])).toEqual(['Acidity is not tested yet.']);
    expect(testProblems([test], [result(160, false)])).toEqual(['Acidity failed.']);
    expect(testProblems([test], [result(160, false), result(150)])).toEqual([]);
    expect(testProblems([test], [result(150), result(160, false)])).toEqual(['Acidity failed.']);
  });

  it('also stops on a failed test that is not required, and on limits made stricter later', () => {
    expect(testProblems([test], [result(140), result(0, false, 'other')])).toEqual([
      'Smell failed.',
    ]);
    expect(testProblems([{ ...test, max: 130 }], [result(140)])).toEqual(['Acidity failed.']);
  });
});

describe('releaseChecks', () => {
  it('has no problems exactly at every limit', () => {
    expect(problems({})).toEqual([]);
  });

  it.each([
    [{ milk: [] }, 'No milk is linked.'],
    [{ milk: [{ ...facts.milk[0]!, status: 'HELD' }] }, 'M-1 is not accepted.'],
    [{ milk: [{ ...facts.milk[0]!, usedMl: 1001 }] }, 'More of M-1 is used than was collected.'],
    [{ milk: [{ ...facts.milk[0]!, failedTests: ['Acidity failed.'] }] }, 'M-1: Acidity failed.'],
    [{ licenceExpiresOn: '2026-04-30' }, 'It had expired on the processing date.'],
    [
      { process: { ...facts.process, heatTemperature: 699 } },
      'It was heated to 69.9 °C. The lowest allowed is 70 °C.',
    ],
    [{ process: { ...facts.process, holdSeconds: null } }, 'The heating time is missing.'],
    [
      { process: { ...facts.process, holdSeconds: 19 } },
      'It was heated for 19 seconds. The shortest allowed is 20.',
    ],
    [
      { process: { ...facts.process, coolTemperature: 51 } },
      'It was cooled to 5.1 °C. The highest allowed is 5 °C.',
    ],
    [{ testProblems: ['Acidity failed.'] }, 'Acidity failed.'],
    [{ useBy: null }, 'It is missing.'],
    [{ useBy: '2026-05-05' }, 'It is too late. The last allowed is 4 May 2026.'],
    [{ today: '2026-05-05' }, 'It has passed.'],
    [{ recalls: ['RC-1'] }, 'It is part of recall RC-1.'],
  ] satisfies [Partial<ReleaseFacts>, string][])('stops for %j', (change, message) => {
    expect(problems(change)).toEqual([message]);
  });

  it('stops while the product has no rules', () => {
    expect(problems({ rule: null })).toHaveLength(2);
  });

  it('counts the shelf life from the packing date', () => {
    expect(lastUseBy('2026-02-27', { shelfLifeDays: 2 })).toBe('2026-03-01');
  });
});

describe('forms', () => {
  it('need limits only for a number, and a product only for batches', () => {
    const test = {
      name: 'Smell',
      method: 'By smell',
      stage: 'MILK',
      kind: 'PASS_FAIL',
      unit: '',
      min: null,
      max: null,
      required: true,
      active: true,
      productId: null,
    };
    expect(createTestSchema.safeParse(test).success).toBe(true);
    expect(createTestSchema.safeParse({ ...test, kind: 'NUMBER' }).success).toBe(false);
    expect(createTestSchema.safeParse({ ...test, productId: 'p' }).success).toBe(false);
    expect(createTestSchema.safeParse({ ...test, kind: 'NUMBER', min: 2, max: 1 }).success).toBe(
      false,
    );
  });

  it('read a result from text, without turning an empty one into zero', () => {
    const form = {
      requestKey: '7f3a1c52-6a53-4d0e-9a55-0d7b0a4f6a11',
      testId: 't',
      value: '',
      passed: 'false',
      date: '2026-05-01',
      minute: '0',
      tester: 'Asha',
    };
    expect(addResultSchema.parse(form)).toMatchObject({ value: null, passed: false, minute: 0 });
    expect(addResultSchema.safeParse({ ...form, value: 'abc' }).success).toBe(false);
    expect(addResultSchema.safeParse({ ...form, minute: '' }).success).toBe(false);
  });
});
