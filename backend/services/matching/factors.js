// Module 7: one job + one worker -> nine values between 0 and 1, and the facts behind them. PURE (no database, no
// clock). The website and the simulation (evaluation/matching) use THIS file.
//
// Never read here, on purpose: the worker's rates, name, bio, languages, profile completion and self-written work
// history; the job's budget and text (they are not in the matching query); the plain star average as a ranking number
// (it only decides whether the sentence "Good reviews" is true). The kind of work (taskType) is not used: a worker has
// no matching field (a limitation).
import { FACTOR_RULES as R, areNearby } from '../../config/matching.js';
import { canonicalCity, marketCity } from '../../config/regions.js';
import { skillById } from '../../config/skillTaxonomy.js';
import { toMatchingSignals } from '../reputation/matchingSignals.js';

const mean = (xs) => xs.reduce((sum, x) => sum + x, 0) / xs.length;
const named = (skillId, name) => ({ skillId, name: name || skillById(skillId)?.name || skillId });

// The value of the approved proof of one skill: disputed proof counts nothing.
const proofValue = (skill) => (skill?.evidenceSummary?.status === 'disputed' ? 0 : R.STRENGTH[skill?.evidenceSummary?.strength] ?? 0);

// "any" or no time overlaps with everything.
const sameTime = (a, b) => !a || !b || a === 'any' || b === 'any' || a === b;

function locationOf(query, city) {
  if (!city || !String(city).trim()) return 'elsewhere';
  if (marketCity(city) === query.marketCity) return 'same';
  return areNearby(query.marketCity, city) ? 'nearby' : 'elsewhere';
}

/**
 * query: toMatchingQuery(job). worker: { _id, skills, experienceYears, city, availability, verificationStatus,
 * updatedAt, reputation (the snapshot or null) }. newWorkerValue: newWorkerRank(platform base rate), the reputation of
 * a worker without a snapshot, exactly as "Best track record" orders it. dayBookings: the worker's ACCEPTED bookings on
 * the job's day, [{ timeSlot }].
 */
export function matchCandidate({ query, worker, newWorkerValue, dayBookings = [] }) {
  const signals = toMatchingSignals(worker.reputation);
  const pub = worker.reputation?.public ?? {};
  const skills = new Map((worker.skills ?? []).map((s) => [s.skillId, s]));
  const needed = query.skillIds;
  const tradeOf = (skillId) => skills.get(skillId)?.category ?? skillById(skillId)?.category ?? null;
  const offered = needed.filter((id) => skills.has(id));

  // the skills whose proof and finished jobs count for this job: the needed ones, or the trade's when none is named
  const counted = needed.length ? needed : [...skills.values()].filter((s) => s.category === query.category).map((s) => s.skillId);
  const isCounted = (skillId) => (needed.length ? needed.includes(skillId) : tradeOf(skillId) === query.category);
  const proofs = counted.map((id) => proofValue(skills.get(id)));

  const sameKind = signals.perSkill.reduce((n, s) => n + (isCounted(s.skillId) ? s.completedJobs : 0), 0);
  const otherJobs = Math.max(0, signals.reliability.completed - sameKind);
  const h = sameKind + R.OTHER_JOBS_SHARE * otherJobs;

  const place = locationOf(query, worker.city);
  const maybeBusy = Boolean(query.preferredDate) && dayBookings.some((b) => sameTime(b.timeSlot, query.timeSlot));
  const status = { Available: 1, Busy: query.urgent ? R.BUSY_URGENT : R.BUSY }[worker.availability] ?? 0;

  const statusOf = (skillId) => skills.get(skillId)?.evidenceSummary?.status;
  const withStatus = (wanted) => counted.filter((id) => statusOf(id) === wanted).map((id) => named(id, skills.get(id).name));
  const rel = signals.reliability;
  return {
    id: String(worker._id),
    worker,
    isNew: signals.isNew,
    completedJobs: rel.completed,
    updatedAt: new Date(worker.updatedAt ?? 0).getTime(),
    values: {
      skill: needed.length ? offered.length / needed.length : 1,
      evidence: proofs.length === 0 ? 0 : needed.length ? mean(proofs) : Math.max(...proofs),
      history: h / (h + R.HISTORY_HALF),
      experience: Math.min(Math.max(worker.experienceYears ?? 0, 0), R.FULL_EXPERIENCE_YEARS) / R.FULL_EXPERIENCE_YEARS,
      reputation: worker.reputation?.score ? signals.expected : newWorkerValue,
      reliability: rel.expected,
      location: { same: 1, nearby: R.NEARBY_CITY, elsewhere: 0 }[place],
      availability: status * (maybeBusy ? R.BOOKED_THEN : 1),
      identity: worker.verificationStatus === 'Verified' ? 1 : 0,
    },
    // The facts the reasons are made of. Public facts, except `reputationValue` (used in a comparison, never shown).
    facts: {
      needed: needed.length,
      offered: offered.map((id) => named(id, skills.get(id).name)),
      missing: needed.filter((id) => !skills.has(id)).map((id) => named(id)),
      proven: withStatus('verified'),
      questioned: withStatus('disputed'), // for the words on the card
      // for the new-worker place only (rank.js): any skill of the job's trade, also one the job does not name
      disputedInTrade: [...skills.keys()].some((id) => statusOf(id) === 'disputed' && (needed.includes(id) || tradeOf(id) === query.category)),
      sameKind,
      otherJobs,
      years: worker.experienceYears ?? null,
      reviewCount: pub.reviewCount ?? 0,
      ratingAverage: pub.ratingAverage ?? null,
      reputationValue: signals.expected,
      // public counts only: finished + cancelled by the worker + no-shows (a job the customer cancelled is not the worker's)
      finished: rel.completed,
      accepted: rel.completed + rel.workerCancelledEarly + rel.workerCancelledLate + rel.noShows,
      noShows: rel.noShows,
      place,
      city: canonicalCity(worker.city) ?? String(worker.city ?? '').trim(),
      availability: worker.availability,
      maybeBusy,
      identity: worker.verificationStatus === 'Verified',
    },
  };
}
