// Module 9: the measures of the claims evaluation (evaluation/claims/metrics.js), on a tiny set that was worked out by hand.
import { describe, test, expect } from 'vitest';
import { decide, intervals, scoreMethod } from '../../evaluation/claims/metrics.js';

const c = (kind, amount, result, who = null) => ({ kind, amount, who, result });
const item = (situation, script, gold, found) => ({ id: `${situation}-worker-${script}`, situation, script, gold, found });
// 3 statements: S1 english: price right, paid with a wrong amount (and so a wrong result); S1 urdu: nothing found; S2 english: one invented claim
const ITEMS = [
  item('S1', 'english', [c('price', 3000, 'same'), c('paid', 500, 'no_record')], [c('price', 3000, 'same'), c('paid', 300, 'different')]),
  item('S1', 'urdu', [c('came', null, 'same')], []),
  item('S2', 'english', [c('cancelled', null, 'same', 'other')], [c('cancelled', null, 'different', 'me'), c('damage', null, 'no_record')]),
];

describe('scoreMethod', () => {
  const s = scoreMethod(ITEMS);
  test('the complete result: kind, amount, who and result must all be right', () => {
    expect(s.complete).toMatchObject({ tp: 1, fp: 3, fn: 3, precision: 0.25, recall: 0.25, f1: 0.25 });
  });
  test('the kinds alone, micro and macro (macro over the kinds that the labels have)', () => {
    expect(s.kinds).toMatchObject({ tp: 3, fp: 1, fn: 1, precision: 0.75, recall: 0.75, f1: 0.75 });
    expect(s.perKind.price).toMatchObject({ f1: 1, labelled: 1 });
    expect(s.perKind.came).toMatchObject({ f1: 0, labelled: 1 });
    expect(s.macroF1).toBeCloseTo((1 + 1 + 0 + 1) / 4, 10); // price, paid, came, cancelled
  });
  test('amounts: over the claims with a value that were found and labelled', () => {
    expect(s.amounts).toEqual({ found: 2, right: 1, share: 0.5 });
  });
  test('a wrong "something else": shown as different, but the labels have no claim of this kind with that result', () => {
    expect(s.wrongDifferent).toEqual({ count: 2, per100: 200 / 3 });
    const right = [item('S3', 'urdu', [c('paid', 500, 'different')], [c('paid', 400, 'different')])]; // another amount, but "something else" is true
    expect(scoreMethod(right).wrongDifferent.count).toBe(0);
  });
  test('per way of writing, and an empty set', () => {
    expect(s.scripts.english.complete).toMatchObject({ tp: 1, fp: 3, fn: 2 });
    expect(s.scripts.urdu.complete).toMatchObject({ tp: 0, fp: 0, fn: 1 });
    expect(Object.keys(s.scripts)).toEqual(['english', 'urdu']);
    expect(s.statements).toBe(3);
    expect(scoreMethod([]).wrongDifferent).toEqual({ count: 0, per100: 0 });
  });
});

describe('intervals: the cases are drawn again, not the statements', () => {
  const many = Array.from({ length: 30 }, (_, i) => ['english', 'urdu'].map((script) => item(`S${i}`, script, [c('price', 100, 'same')], i % 3 === 0 ? [] : [c('price', 100, 'same')]))).flat();
  const better = many.map((x) => ({ ...x, found: x.gold }));
  test('the interval holds the value, is the same every time, and is wider than for statements that do not depend on each other', () => {
    const a = intervals(many, { resamples: 400 });
    expect(a).toEqual(intervals(many, { resamples: 400 }));
    const { f1 } = scoreMethod(many).complete;
    expect(a.f1.low).toBeLessThan(f1);
    expect(a.f1.high).toBeGreaterThan(f1);
    const alone = intervals(many.map((x, i) => ({ ...x, situation: `T${i}` })), { resamples: 400 });
    expect(a.f1.high - a.f1.low).toBeGreaterThan(alone.f1.high - alone.f1.low);
  });
  test('the difference between two methods on the same draws', () => {
    const d = intervals(better, { against: many, resamples: 400 }).difference;
    expect(d.value).toBeCloseTo(1 - scoreMethod(many).complete.f1, 10);
    expect(d.low).toBeGreaterThan(0);
    expect(intervals(many, { against: many, resamples: 50 }).difference).toEqual({ value: 0, low: 0, high: 0 });
    expect(() => intervals(many, { against: many.slice(1), resamples: 5 })).toThrow(); // not the same statements
  });
});

describe('decide: H1 to H3 as they were written before the run', () => {
  const input = (h1 = {}, h2 = {}, wrong = {}) => ({
    rulesMinusCard: { value: 0.3, low: 0.2, high: 0.4, ...h1 }, bothMinusRules: { value: 0.02, low: 0.001, high: 0.04, ...h2 }, wrongDifferentPer100: { rules: 5, model: 4, both: 5, ...wrong },
  });
  const met = (x) => decide(x).map((h) => [h.id, h.met]);
  test('all three are met at their borders', () => { expect(met(input())).toEqual([['H1', true], ['H2', true], ['H3', true]]); });
  test('an interval that touches 0 is not above 0; one method with more than 5 is enough to fail H3', () => {
    expect(met(input({ low: 0 }, { low: -0.001 }, { model: 5.01 }))).toEqual([['H1', false], ['H2', false], ['H3', false]]);
    expect(decide(input({}, {}, { model: 5.01 }))[2].failed).toEqual(['model: 5.01 per 100 statements']);
  });
});
