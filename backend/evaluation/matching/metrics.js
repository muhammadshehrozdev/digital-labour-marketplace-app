// Measures of one list and of exposure (Module 7). PURE. NDCG, summaries and the paired comparison come from the
// Module 4 metrics (evaluation/reputation/metrics.js).
import { dcg, mean } from '../reputation/metrics.js';

// list: [{ gain, isNew }] in the order of the method; allGains: the gains of ALL candidates (for the best possible order).
export function idealDcg(allGains, ks = [5, 10]) {
  const sorted = Float64Array.from(allGains).sort().reverse();
  return Object.fromEntries(ks.map((k) => [k, dcg([...sorted.slice(0, k)], k)]));
}

export function listMetrics(list, allGains, ideal = idealDcg(allGains)) {
  const gains = list.slice(0, 10).map((x) => x.gain);
  const five = list.slice(0, 5);
  return {
    ndcg5: ideal[5] ? dcg(gains, 5) / ideal[5] : 0,
    ndcg10: ideal[10] ? dcg(gains, 10) / ideal[10] : 0,
    chance5: mean(gains.slice(0, 5)) ?? 0,
    new5: five.length ? five.filter((x) => x.isNew).length / five.length : 0,
  };
}

// The Gini coefficient: 0 = everybody has the same, near 1 = one has everything.
export function gini(values) {
  const xs = [...values].sort((a, b) => a - b);
  const total = xs.reduce((s, x) => s + x, 0);
  if (total === 0) return 0;
  const n = xs.length;
  return Math.max(0, (2 * xs.reduce((s, x, i) => s + (i + 1) * x, 0)) / (n * total) - (n + 1) / n);
}
