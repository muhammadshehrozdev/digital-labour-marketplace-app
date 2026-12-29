// Module 7: the order of "Best match". PURE.
//   1. two groups: first the workers who offer at least one needed skill, then the other workers of the trade
//   2. inside a group: higher score, then more finished jobs, then the newest profile change, then the id
//   3. the new-worker place: when more than five workers are listed and none of the first five is new, one suitable new
//      worker moves to place 5
import { createHash } from 'node:crypto';
import { NEW_WORKER_PLACE } from '../../config/matching.js';
import { contributionsOf, factorMeans, sumOfWeights, weightedScore } from './score.js';

const byId = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const groupOf = (c) => (c.values.skill > 0 ? 1 : 2);

const inOrder = (a, b) => a.group - b.group
  || b.score - a.score
  || b.candidate.completedJobs - a.candidate.completedJobs
  || b.candidate.updatedAt - a.candidate.updatedAt
  || byId(a.candidate.id, b.candidate.id);

// Offers every needed skill, available with no booking at that time, same city, no disputed proof for any skill of the job's
// trade (this last condition was widened after the test run; the simulated workers have no disputed proof).
const isSuitableNew = ({ isNew, values, facts }) => isNew && values.skill === 1 && values.availability === 1 && values.location === 1 && !facts.disputedInTrade;

// The new workers who may take the place, in score order; empty when the rule does not apply to this list.
export function newWorkersForPlace(entries) {
  const first = entries.slice(0, NEW_WORKER_PLACE);
  if (entries.length <= NEW_WORKER_PLACE || first.some((e) => e.candidate.isNew)) return [];
  return entries.slice(NEW_WORKER_PLACE).filter((e) => isSuitableNew(e.candidate));
}

// The same chance for every suitable new worker over many jobs, and always the same worker for one job.
export function pickForJob(suitable, jobId) {
  const sorted = [...suitable].sort((a, b) => byId(a.candidate.id, b.candidate.id));
  const number = Number.parseInt(createHash('sha256').update(String(jobId)).digest('hex').slice(0, 8), 16);
  return sorted[number % sorted.length];
}

// Steps 1 and 2: the candidates in order, without the new-worker place.
export const sortCandidates = (candidates, weights) => candidates
  .map((candidate) => ({ candidate, group: groupOf(candidate), score: weightedScore(weights, candidate.values), newWorkerPlace: false }))
  .sort(inOrder);

// Step 3: a new list with the chosen new worker at place 5 (the others move down by one), or the same order.
export function withNewWorkerPlace(entries, jobId, pick = pickForJob) {
  const suitable = newWorkersForPlace(entries);
  if (suitable.length === 0) return entries;
  const chosen = pick(suitable, jobId);
  const others = entries.filter((e) => e !== chosen);
  return [...others.slice(0, NEW_WORKER_PLACE - 1), { ...chosen, newWorkerPlace: true }, ...others.slice(NEW_WORKER_PLACE - 1)];
}

/**
 * candidates: matchCandidate() results; weights: one number per factor; jobId: for the new-worker place, which
 * newWorkerPlace: false switches off. Returns every worker with place, group, score and contributions.
 */
export function orderCandidates(candidates, weights, { jobId, newWorkerPlace = true } = {}) {
  const sorted = sortCandidates(candidates, weights);
  const entries = newWorkerPlace ? withNewWorkerPlace(sorted, jobId) : sorted;
  const means = factorMeans(candidates.map((c) => c.values));
  return {
    list: entries.map((e, i) => ({ ...e, place: i + 1, contributions: contributionsOf(weights, e.candidate.values, means) })),
    means,
    weightSum: sumOfWeights(weights),
    placed: entries.find((e) => e.newWorkerPlace)?.candidate.id ?? null,
  };
}
