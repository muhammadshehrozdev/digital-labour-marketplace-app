// The measures and the two choices (threshold, candidate) of the second reader. PURE, ids and counts only.
// row: { id, situation, script, labels, found, asked }: the claims of the labels, the claims of the card and the word lists, the questions.
// A claim or a question is { kind, amount, who } (in the test run also `result`); each kind at most once per list.
import { CLAIM_KINDS } from '../../../config/claims.js';
import { percentile } from '../../job-analysis/metrics.js';
import { prf, seededRandom, sumCounts } from '../../skill-extraction/metrics.js';

export const RULE = Object.freeze({ share: 0.5, questions: 20, close: 2, maxBytes: 500 * 1024 });
export const BOOTSTRAP = Object.freeze({ resamples: 2000, seed: 20261228 });
export const TARGETS = Object.freeze({ H4: 1 / 3, H5: 1 / 5 });

const of = (claims, kind) => claims.find((c) => c.kind === kind);
export const isRight = (row, q) => Boolean(of(row.labels, q.kind));
export const isComplete = (row, q) => { const c = of(row.labels, q.kind); return Boolean(c) && c.amount === q.amount && c.who === q.who; };
// "Yes" when the kind is said and the question names no wrong amount and no wrong `who` (an assumption about people)
export const saysYes = (row, q) => { const c = of(row.labels, q.kind); return Boolean(c) && (q.amount === null || q.amount === c.amount) && (q.who === null || q.who === c.who); };
const missedOf = (row) => row.labels.filter((c) => !of(row.found, c.kind));

const complete = (labels, claims) => { const tp = claims.filter((c) => { const g = of(labels, c.kind); return g && g.amount === c.amount && g.who === c.who && g.result === c.result; }).length; return { tp, fp: claims.length - tp, fn: labels.length - tp }; };
const before = (row) => complete(row.labels, row.found);
const after = (row) => complete(row.labels, [...row.found, ...row.asked.filter((q) => saysYes(row, q))]);

const share = (a, b) => (b ? a / b : 0);
function sums(rows) {
  const s = { statements: rows.length, withQuestion: 0, questions: 0, right: 0, complete: 0, missed: 0, missedFound: 0 };
  for (const row of rows) {
    const missed = missedOf(row);
    if (row.asked.length) s.withQuestion += 1;
    s.questions += row.asked.length;
    s.right += row.asked.filter((q) => isRight(row, q)).length;
    s.complete += row.asked.filter((q) => isComplete(row, q)).length;
    s.missed += missed.length;
    s.missedFound += missed.filter((c) => of(row.asked, c.kind)).length;
  }
  return s;
}
export function measure(rows) {
  const s = sums(rows);
  return {
    ...s, share: share(s.right, s.questions), completeShare: share(s.complete, s.questions), foundShare: share(s.missedFound, s.missed), per100: 100 * share(s.withQuestion, s.statements),
    f1Before: prf(sumCounts(rows.map(before))).f1, f1After: prf(sumCounts(rows.map(after))).f1,
    kinds: Object.fromEntries(CLAIM_KINDS.map((k) => [k, { asked: rows.filter((r) => of(r.asked, k)).length, right: rows.filter((r) => of(r.asked, k) && of(r.labels, k)).length, missed: rows.filter((r) => of(r.labels, k) && !of(r.found, k)).length }])),
  };
}

// 95% intervals: the CASES are drawn again. guess: the same statements with the questions of the guess without words.
export function intervals(rows, { guess = null, resamples = BOOTSTRAP.resamples, seed = BOOTSTRAP.seed } = {}) {
  if (guess && (guess.length !== rows.length || guess.some((r, i) => r.id !== rows[i].id))) throw new Error('the two methods must have the same statements');
  const cases = [...Map.groupBy(rows.keys(), (i) => rows[i].situation).values()].map((at) => {
    const mine = at.map((i) => rows[i]);
    return { ...sums(mine), before: sumCounts(mine.map(before)), after: sumCounts(mine.map(after)), guess: guess ? sums(at.map((i) => guess[i])) : null };
  });
  const values = (list) => {
    const sum = (f) => list.reduce((s, c) => s + f(c), 0);
    const mine = share(sum((c) => c.right), sum((c) => c.questions));
    const [f1Before, f1After] = ['before', 'after'].map((k) => prf(sumCounts(list.map((c) => c[k]))).f1);
    return {
      share: mine, foundShare: share(sum((c) => c.missedFound), sum((c) => c.missed)), per100: 100 * share(sum((c) => c.withQuestion), sum((c) => c.statements)), f1Before, f1After, f1Gain: f1After - f1Before,
      ...(guess ? { minusGuess: mine - share(sum((c) => c.guess.right), sum((c) => c.guess.questions)) } : {}),
    };
  };
  const rand = seededRandom(seed);
  const draws = Array.from({ length: resamples }, () => values(cases.map(() => cases[Math.floor(rand() * cases.length)])));
  return Object.fromEntries(Object.entries(values(cases)).map(([k, value]) => {
    const sorted = draws.map((d) => d[k]).sort((a, b) => a - b);
    return [k, { value, low: percentile(sorted, 0.025), high: percentile(sorted, 0.975) }];
  }));
}

// ---- the rules of a choice ----
// curve: [{ threshold, questions, right }], the lowest threshold first
export function chooseThreshold(curve) {
  const list = curve.filter((c) => c.questions >= RULE.questions).map((c) => ({ ...c, share: c.right / c.questions }));
  if (list.length === 0) return null;
  const half = list.find((c) => c.share >= RULE.share);
  if (half) return { ...half, half: true };
  return { ...list.reduce((best, c) => (c.share > best.share ? c : best)), half: false };
}
// list: [{ id, bytes, choice }] in the order of the protocol
export function chooseCandidate(list) {
  const usable = list.filter((c) => c.choice && c.bytes <= RULE.maxBytes);
  if (usable.length === 0) throw new Error('no candidate has a threshold with enough questions and a file that is small enough');
  const smallest = (some) => some.reduce((a, b) => (b.bytes < a.bytes ? b : a));
  const half = usable.filter((c) => c.choice.half);
  if (half.length) { const most = Math.max(...half.map((c) => c.choice.right)); return smallest(half.filter((c) => c.choice.right >= most - RULE.close)).id; }
  const best = Math.max(...usable.map((c) => c.choice.share));
  return smallest(usable.filter((c) => c.choice.share === best)).id;
}

// The n strongest questions of all statements: asked[i] = [{ …question, value }]. order: a number for each statement, for equal values.
export function strongest(asked, n, order) {
  const all = asked.flatMap((list, i) => list.map((q, k) => ({ i, k, value: q.value })));
  all.sort((a, b) => b.value - a.value || order[a.i] - order[b.i] || a.k - b.k);
  const keep = new Set(all.slice(0, n).map((x) => `${x.i}:${x.k}`));
  return asked.map((list, i) => list.filter((_, k) => keep.has(`${i}:${k}`)));
}

// Written before the data
export function decide(ranges) {
  const f = (x) => x.toFixed(3);
  const show = ({ value, low, high }) => `${f(value)}, interval ${f(low)} to ${f(high)}`;
  return [
    { id: 'H4', text: 'at least one third of the questions are right', met: ranges.share.value >= TARGETS.H4, numbers: show(ranges.share) },
    { id: 'H5', text: 'the questions find at least one fifth of the claims that the word lists missed', met: ranges.foundShare.value >= TARGETS.H5, numbers: show(ranges.foundShare) },
    { id: 'H6', text: 'more questions are right than with the guess without words, with the same number of questions', met: ranges.minusGuess.low > 0, numbers: show(ranges.minusGuess) },
  ];
}
