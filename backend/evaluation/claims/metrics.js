// The measures of the claims evaluation. PURE.
// item: { id, situation, script, gold: [claims with result], found: [claims with result] }; each kind at most once per list.
import { CLAIMS, CLAIM_KINDS } from '../../config/claims.js';
import { percentile } from '../job-analysis/metrics.js';
import { prf, seededRandom, sumCounts } from '../skill-extraction/metrics.js';

export const BOOTSTRAP = Object.freeze({ resamples: 2000, seed: 20261227 });
export const WRONG_DIFFERENT_MAX = 5; // H3, per 100 statements

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sameClaim = (a, b) => a.amount === b.amount && a.who === b.who && a.result === b.result;
const of = (claims, kind) => claims.find((c) => c.kind === kind);

// Counts of one statement; f(gold, found) says whether a found claim of the right kind is right.
function counts({ gold, found }, right) {
  const tp = found.filter((c) => { const g = of(gold, c.kind); return g && right(g, c); }).length;
  return { tp, fp: found.length - tp, fn: gold.length - tp };
}
const completeOf = (x) => counts(x, sameClaim);
const kindsOf = (x) => counts(x, () => true);
const wrongDifferent = (x) => x.found.filter((c) => c.result === 'different' && of(x.gold, c.kind)?.result !== 'different').length;

function scores(items) {
  const only = (x, kind) => ({ gold: x.gold.filter((c) => c.kind === kind), found: x.found.filter((c) => c.kind === kind) });
  const perKind = Object.fromEntries(CLAIM_KINDS.map((kind) => {
    const mine = items.map((x) => only(x, kind));
    return [kind, { ...prf(sumCounts(mine.map(kindsOf))), completeF1: prf(sumCounts(mine.map(completeOf))).f1, labelled: mine.filter((x) => x.gold.length).length }];
  }));
  const withValue = items.flatMap((x) => x.found.filter((c) => CLAIMS[c.kind].value === 'amount' && of(x.gold, c.kind)).map((c) => of(x.gold, c.kind).amount === c.amount));
  const wrong = items.reduce((sum, x) => sum + wrongDifferent(x), 0);
  return {
    statements: items.length,
    complete: prf(sumCounts(items.map(completeOf))), kinds: prf(sumCounts(items.map(kindsOf))),
    macroF1: mean(Object.values(perKind).filter((k) => k.labelled).map((k) => k.f1)), perKind,
    amounts: { found: withValue.length, right: withValue.filter(Boolean).length, share: withValue.length ? withValue.filter(Boolean).length / withValue.length : 0 },
    wrongDifferent: { count: wrong, per100: items.length ? (100 * wrong) / items.length : 0 },
  };
}

export function scoreMethod(items) {
  const scripts = [...new Set(items.map((x) => x.script))];
  return { ...scores(items), scripts: Object.fromEntries(scripts.map((s) => [s, scores(items.filter((x) => x.script === s))])) };
}

// 95% intervals: the CASES are drawn again (its 8 statements stay together, because they say the same thing). With `against` (the same
// statements, another method) also the difference of the F1 of the complete result, on the same draws.
export function intervals(items, { against = null, resamples = BOOTSTRAP.resamples, seed = BOOTSTRAP.seed } = {}) {
  if (against && (against.length !== items.length || against.some((x, i) => x.id !== items[i].id))) throw new Error('the two methods must have the same statements');
  const cases = [...Map.groupBy(items.keys(), (i) => items[i].situation).values()];
  const perCase = (list) => cases.map((idx) => sumCounts(idx.map((i) => completeOf(list[i]))));
  const wrongs = cases.map((idx) => ({ wrong: idx.reduce((s, i) => s + wrongDifferent(items[i]), 0), n: idx.length }));
  const [mine, other] = [perCase(items), against && perCase(against)];
  const f1 = (list, draw) => prf(sumCounts(draw.map((i) => list[i]))).f1;
  const rand = seededRandom(seed);
  const values = { f1: [], wrong: [], difference: [] };
  for (let b = 0; b < resamples; b += 1) {
    const draw = cases.map(() => Math.floor(rand() * cases.length));
    values.f1.push(f1(mine, draw));
    values.wrong.push((100 * draw.reduce((s, i) => s + wrongs[i].wrong, 0)) / draw.reduce((s, i) => s + wrongs[i].n, 0));
    if (other) values.difference.push(f1(mine, draw) - f1(other, draw));
  }
  const range = (xs) => { const s = [...xs].sort((a, b) => a - b); return { low: percentile(s, 0.025), high: percentile(s, 0.975) }; };
  const all = cases.map((_, i) => i);
  return {
    f1: range(values.f1), wrongDifferentPer100: range(values.wrong),
    ...(other ? { difference: { value: f1(mine, all) - f1(other, all), ...range(values.difference) } } : {}),
  };
}

// Written before the data.
export function decide({ rulesMinusCard, bothMinusRules, wrongDifferentPer100 }) {
  const above = (id, text, d) => ({ id, text, met: d.low > 0, failed: d.low > 0 ? [] : [`difference ${d.value.toFixed(3)}, interval ${d.low.toFixed(3)} to ${d.high.toFixed(3)}`] });
  const tooMany = Object.entries(wrongDifferentPer100).filter(([, x]) => x > WRONG_DIFFERENT_MAX).map(([m, x]) => `${m}: ${x.toFixed(2)} per 100 statements`);
  return [
    above('H1', 'rules has a higher F1 of the complete result than card', rulesMinusCard),
    above('H2', 'both has a higher F1 of the complete result than rules', bothMinusRules),
    { id: 'H3', text: 'rules, model and both each show at most 5 wrong "something else" per 100 statements', met: tooMany.length === 0, failed: tooMany },
  ];
}
