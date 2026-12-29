// Module 9, second reader: the measures and the choices of the protocol, with numbers that were counted by hand.
import { describe, expect, test } from 'vitest';
import { RULE, chooseCandidate, chooseThreshold, decide, intervals, measure, saysYes, strongest } from '../../evaluation/claims/second-reader/metrics.js';

const c = (kind, amount = null, who = null) => ({ kind, amount, who });
const rows = [
  // one missed claim, asked with the right amount
  { id: 'a', situation: 'S1', labels: [c('price', 3000), c('not_paid', 1000)], found: [c('price', 3000)], asked: [c('not_paid', 1000)] },
  // two missed claims, one asked with a wrong amount, one wrong question
  { id: 'b', situation: 'S1', labels: [c('paid', 500), c('came'), c('finished')], found: [c('came')], asked: [c('paid', 700), c('damage')] },
  // nothing missed, no question
  { id: 'c', situation: 'S2', labels: [c('damage')], found: [c('damage')], asked: [] },
  // right kind, no amount in the question although the label has one
  { id: 'd', situation: 'S3', labels: [c('extra_cost', 800)], found: [], asked: [c('extra_cost')] },
];

describe('the measures', () => {
  const m = measure(rows);
  test('questions, right ones, missed claims, statements with a question', () => {
    expect(m).toMatchObject({ statements: 4, questions: 4, right: 3, complete: 1, share: 3 / 4, completeShare: 1 / 4, missed: 4, missedFound: 3, foundShare: 3 / 4, withQuestion: 3, per100: 75 });
    expect(m.kinds.not_paid).toEqual({ asked: 1, right: 1, missed: 1 });
    expect(m.kinds.damage).toEqual({ asked: 1, right: 0, missed: 0 });
  });
  test('a true answer: yes for the right kind without a wrong amount, no for the rest', () => {
    expect(rows.flatMap((r) => r.asked.map((q) => saysYes(r, q)))).toEqual([true, false, false, true]);
  });
  test('F1 before and after the questions', () => {
    // before: 3 right, 0 wrong, 4 missing -> 2*1*(3/7)/(1+3/7) = 0.6; after: not_paid is right, extra_cost has no amount and is wrong
    expect(m.f1Before).toBeCloseTo(0.6, 10);
    expect(m.f1After).toBeCloseTo((2 * (4 / 5) * (4 / 7)) / (4 / 5 + 4 / 7), 10);
  });
  test('nothing asked and nothing missed gives 0, not an error', () => expect(measure([rows[2]])).toMatchObject({ share: 0, foundShare: 0, per100: 0, f1Before: 1 }));
});

describe('the intervals', () => {
  test('the value is the one of all cases; the same seed gives the same interval', () => {
    const guess = rows.map((r) => ({ ...r, asked: r.id === 'c' ? [c('price', 1)] : [] }));
    const x = intervals(rows, { guess, resamples: 200 });
    expect(x.share.value).toBe(3 / 4);
    expect(x.minusGuess.value).toBe(3 / 4);
    expect(x.share.low).toBeLessThanOrEqual(x.share.value);
    expect(x.share.high).toBeGreaterThanOrEqual(x.share.value);
    expect(intervals(rows, { guess, resamples: 200 })).toEqual(x);
    expect(() => intervals(rows, { guess: guess.slice(1) })).toThrow(/same statements/);
  });
});

describe('the threshold rule', () => {
  const at = (threshold, questions, right) => ({ threshold, questions, right });
  test('the lowest threshold with at least half right and at least 20 questions', () => {
    expect(chooseThreshold([at(0.4, 60, 20), at(0.5, 40, 20), at(0.6, 30, 18), at(0.7, 10, 9)])).toMatchObject({ threshold: 0.5, right: 20, half: true });
  });
  test('fewer than 20 questions do not count', () => expect(chooseThreshold([at(0.4, 50, 10), at(0.7, 19, 19)])).toMatchObject({ threshold: 0.4, half: false }));
  test('nobody reaches one half: the highest share, and it says so', () => expect(chooseThreshold([at(0.4, 50, 10), at(0.5, 30, 12), at(0.6, 20, 7)])).toMatchObject({ threshold: 0.5, half: false }));
  test('never 20 questions', () => expect(chooseThreshold([at(0.4, 5, 5)])).toBe(null));
});

describe('the choice of the candidate', () => {
  const one = (id, bytes, right, share, half = true) => ({ id, bytes, choice: { right, share, half } });
  test('the most right questions; within 2 the smaller file', () => {
    expect(chooseCandidate([one('a', 400, 20, 0.5), one('b', 300, 25, 0.5)])).toBe('b');
    expect(chooseCandidate([one('a', 200, 23, 0.5), one('b', 300, 25, 0.5)])).toBe('a');
    expect(chooseCandidate([one('a', 200, 22, 0.5), one('b', 300, 25, 0.5)])).toBe('b');
  });
  test('one that reaches one half goes before one that does not', () => expect(chooseCandidate([one('a', 1, 90, 0.4, false), one('b', 300, 21, 0.5)])).toBe('b'));
  test('nobody reaches one half: the highest share', () => expect(chooseCandidate([one('a', 1, 90, 0.4, false), one('b', 300, 21, 0.45, false)])).toBe('b'));
  test('a file that is too large, or no threshold, is not taken', () => {
    expect(chooseCandidate([one('a', RULE.maxBytes + 1, 50, 0.6), one('b', 300, 21, 0.5)])).toBe('b');
    expect(() => chooseCandidate([{ id: 'a', bytes: 1, choice: null }])).toThrow(/no candidate/);
  });
});

test('the same number of questions: the strongest first, equal ones in the given order', () => {
  const asked = [[{ kind: 'x', value: 0.5 }], [{ kind: 'y', value: 0.9 }, { kind: 'z', value: 0.5 }], [{ kind: 'w', value: 0.5 }]];
  expect(strongest(asked, 2, [2, 1, 0])).toEqual([[], [{ kind: 'y', value: 0.9 }], [{ kind: 'w', value: 0.5 }]]);
  expect(strongest(asked, 9, [0, 1, 2])).toEqual(asked);
});

test('the hypotheses: H4 and H5 by the value, H6 by the interval', () => {
  const r = (value, low, high) => ({ value, low, high });
  const met = (a, b, d) => decide({ share: a, foundShare: b, minusGuess: d }).map((h) => h.met);
  expect(met(r(0.34, 0.1, 0.6), r(0.2, 0, 0.4), r(0.2, 0.01, 0.4))).toEqual([true, true, true]);
  expect(met(r(0.33, 0.1, 0.6), r(0.19, 0, 0.4), r(0.2, 0, 0.4))).toEqual([false, false, false]);
});
