// The orders that are compared. The new ones IMPORT the production engine
// (services/matching/): nothing is copied. A method: (candidates, jobId) -> the candidates in order.
import { MATCH_FACTORS } from '../../config/matching.js';
import { sortCandidates, withNewWorkerPlace } from '../../services/matching/rank.js';

// ---- the orders that exist today: no groups, no new-worker place ----
const newest = (a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1);
const stars = (c) => (c.facts.reviewCount ? c.facts.ratingAverage : -1);
const track = (a, b) => b.values.reputation - a.values.reputation || b.completedJobs - a.completedJobs || newest(a, b);
export const TODAY = Object.freeze({
  updated: { label: 'Recently updated (a random order here)', compare: newest },
  stars: { label: 'Average of stars', compare: (a, b) => stars(b) - stars(a) || newest(a, b) },
  track_record: { label: 'Best track record', compare: track },
  skills_then_track: { label: 'Most of the needed skills, then track record', compare: (a, b) => b.values.skill - a.values.skill || track(a, b) },
});

const EQUAL = Object.freeze(Object.fromEntries(MATCH_FACTORS.map((k) => [k, 1])));
const bestScored = (suitable) => suitable[0]; // the variant "+best_new"
const candidatesOf = (entries) => entries.map((e) => e.candidate);

// weights: { formula, trained } (trained may be null before the training)
export function buildMethods({ formula, trained }) {
  const methods = {};
  for (const [name, { label, compare }] of Object.entries(TODAY)) methods[name] = { label, kind: 'today', order: (cs) => [...cs].sort(compare) };

  const add = (name, label, weights, { kind = 'new', bestNew = false } = {}) => {
    methods[name] = { label, kind, weights, order: (cs) => candidatesOf(sortCandidates(cs, weights)) };
    methods[`${name}+place`] = { label: `${label}, with the new-worker place`, kind, weights, order: (cs, jobId) => candidatesOf(withNewWorkerPlace(sortCandidates(cs, weights), jobId)) };
    if (bestNew) methods[`${name}+best_new`] = { label: `${label}, place 5 always to the best-scored new worker`, kind, weights, order: (cs, jobId) => candidatesOf(withNewWorkerPlace(sortCandidates(cs, weights), jobId, bestScored)) };
  };
  add('equal', 'Equal weights', EQUAL);
  const main = { formula: ['Formula (weights set by hand)', formula], trained: ['Trained model', trained] };
  for (const [name, [label, weights]] of Object.entries(main)) if (weights) add(name, label, weights, { bestNew: true });
  for (const [name, [label, weights]] of Object.entries(main)) {
    if (weights) for (const k of MATCH_FACTORS) add(`${name}-${k}`, `${label}, without "${k}"`, { ...weights, [k]: 0 }, { kind: 'ablation' });
  }
  return methods;
}
