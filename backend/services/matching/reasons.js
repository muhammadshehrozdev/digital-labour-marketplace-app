// Module 7: the reasons of one worker as codes with public facts; the website turns them into sentences in three
// languages. PURE. A reason is shown only when its factor does not lower the worker (contribution >= 0)
// AND the fact is true. No score, weight, contribution or engine number leaves this file.
import { MATCH_FACTORS, REASON_RULES as R } from '../../config/matching.js';
import { effectWord } from './score.js';

const point = (code, params = {}) => ({ code, params });

const skillLine = (f) => {
  if (f.offered.length === 0) return point('trade_only'); // group 2, or a job that names no skill
  return point(f.offered.length === f.needed ? 'skill_all' : 'skill_some', { skills: f.offered });
};
const cityLine = (f) => point(f.place === 'same' ? 'same_city' : 'nearby_city', { city: f.city });

// factor -> the reason, or null when it is not true
const REASONS = {
  evidence: (f) => (f.proven.length ? point('evidence', { skills: f.proven }) : null),
  history: (f) => (f.sameKind >= 1 ? point('history_skill', { count: f.sameKind }) : f.otherJobs >= 1 ? point('history_any', { count: f.otherJobs }) : null),
  experience: (f) => (f.years >= R.MIN_YEARS ? point('experience', { years: f.years }) : null),
  reputation: (f, { baseRate }) => (f.reviewCount >= 1 && f.ratingAverage >= R.MIN_STARS && f.reputationValue >= baseRate ? point('reputation') : null),
  reliability: (f) => (f.accepted >= R.MIN_ACCEPTED && f.finished / f.accepted >= R.MIN_FINISHED_SHARE && f.noShows === 0 ? point('reliability', { done: f.finished, accepted: f.accepted }) : null),
  availability: (f) => (f.availability === 'Available' && !f.maybeBusy ? point('available') : null),
  identity: (f) => (f.identity ? point('identity') : null),
};

// In order of priority. "May be busy on that day" never says that a booking exists.
function goodToKnow(f) {
  return [
    f.availability === 'Offline' && point('offline'),
    f.questioned.length > 0 && point('disputed_proof', { skills: f.questioned }),
    f.maybeBusy && point('day_maybe_busy'),
    f.availability === 'Busy' && point('busy'),
    f.missing.length > 0 && point('missing_skills', { skills: f.missing }),
  ].filter(Boolean).slice(0, R.MAX_GOOD_TO_KNOW);
}

// The fact of every factor for "See all points": true whatever its effect.
const FACTS = {
  skill: (f) => (f.needed > 0 && f.offered.length === 0 ? point('missing_skills', { skills: f.missing }) : skillLine(f)),
  evidence: (f) => REASONS.evidence(f) ?? (f.questioned.length ? point('disputed_proof', { skills: f.questioned }) : point('evidence_none')),
  history: (f) => REASONS.history(f) ?? point('history_none'),
  experience: (f) => (f.years >= 1 ? point('experience', { years: f.years }) : point('experience_none')),
  reputation: (f, context) => REASONS.reputation(f, context) ?? (f.reviewCount ? point('reviews', { count: f.reviewCount }) : point('reviews_none')),
  reliability: (f) => (f.accepted ? point('reliability', { done: f.finished, accepted: f.accepted }) : point('reliability_none')),
  location: cityLine,
  availability: (f) => (f.availability === 'Offline' ? point('offline') : f.maybeBusy ? point('day_maybe_busy') : point(f.availability === 'Busy' ? 'busy' : 'available')),
  identity: (f) => REASONS.identity(f) ?? point('identity_none'),
};

/**
 * entry: one element of orderCandidates().list; baseRate: the platform's typical rating; weightSum: of the method.
 * Returns { reasons, goodToKnow, factors: [{ key, effect, fact }] } with public facts only.
 */
export function explain({ candidate, contributions }, { baseRate, weightSum, maxReasons = R.MAX_REASONS }) {
  const f = candidate.facts;
  const more = MATCH_FACTORS
    .filter((key) => REASONS[key] && contributions[key] >= 0)
    .map((key) => ({ contribution: contributions[key], reason: REASONS[key](f, { baseRate }) }))
    .filter((x) => x.reason)
    .sort((a, b) => b.contribution - a.contribution) // equal: the order of the factors (sort is stable)
    .slice(0, maxReasons)
    .map((x) => x.reason);
  return {
    reasons: [skillLine(f), cityLine(f), ...more],
    goodToKnow: goodToKnow(f),
    factors: MATCH_FACTORS.map((key) => ({ key, effect: effectWord(contributions[key], weightSum), fact: FACTS[key](f, { baseRate }) })),
  };
}
