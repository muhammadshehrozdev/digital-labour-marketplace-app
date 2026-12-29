// The simulated world of Module 7. Deterministic: the same seed and the same changes
// always give the same world. Every worker has its own random streams and every draw is made in a fixed order, so a
// world that changes one probability keeps all the other people, skills and jobs exactly as they were.
import { createRng } from '../reputation/rng.js';
import { starsFrom } from '../reputation/simulate.js';
import { platformBaseRate, starsToEvidence } from '../../services/reputation/reputationEngine.js';
import { newWorkerRank } from '../../services/reputation/matchingSignals.js';
import { snapshotFrom } from '../../services/reputation/snapshot.js';
import { toMatchingQuery } from '../../services/jobs/matchingQuery.js';
import { skillById } from '../../config/skillTaxonomy.js';
import { DAY_MS, SIM, SIM_NOW } from './config.js';

const STREAMS = { person: 1, claims: 2, history: 3, fake: 4, job: 5, booked: 6, training: 7, marketStatus: 8, marketChoice: 9, marketOutcome: 10 };
const mix = (h, x) => Math.imul(h ^ (x + 0x9e3779b9 + (h << 6) + (h >>> 2)), 0x85ebca6b) >>> 0;
// a generator of its own for one purpose, one worker (or job) and one seed
export const stream = (seed, name, index = 0) => createRng(mix(mix(mix(0x2545f491, seed), STREAMS[name]), index));

const clip01 = (x) => Math.min(1, Math.max(0, x));
const daysAgo = (days, now) => new Date(now.getTime() - days * DAY_MS);
const NAMES = Object.fromEntries(SIM.skills.map((id) => [id, skillById(id).name]));

// ---- one worker ----
function createPerson(seed, index, s) {
  const rng = stream(seed, 'person', index);
  const years = Math.min(s.experienceMax, rng.gamma(s.experienceShape) * s.experienceScale);
  const talent = rng.beta(...s.qualityBeta);
  const othersYears = Math.min(s.experienceMax, rng.gamma(s.experienceShape) * s.experienceScale);
  const rel = rng.beta(...s.reliabilityBeta);
  const quality = clip01(s.qualityShare * talent + (1 - s.qualityShare) * (Math.min(s.yearsSayNothing ? othersYears : years, s.fullExperienceYears) / s.fullExperienceYears));
  const trueSkills = rng.shuffle(s.skills).slice(0, rng.int(s.trueSkillsMin, s.trueSkillsMax));
  const exaggerates = rng.next() < s.exaggerate;
  const extraYears = Math.abs(rng.normal(0, s.exaggerateSd));
  const emptyYears = rng.next() < s.emptyYears;
  const isNew = rng.next() < s.shareNew;
  const verified = rng.next() < s.identityBase + s.identityReliability * rel;
  const status = rng.next();
  const nearby = rng.next() < s.shareNearby;
  const updated = rng.next();

  const claims = stream(seed, 'claims', index);
  const falseSkills = [];
  const skills = [];
  for (const skillId of s.skills) {
    const [claimed, proven, strong] = [claims.next(), claims.next(), claims.next()];
    const real = trueSkills.includes(skillId);
    if (!real && claimed >= s.falseClaim) continue;
    if (!real) falseSkills.push(skillId);
    const approved = proven < (real ? s.proofTrue : s.proofFalse);
    skills.push({
      skillId, name: NAMES[skillId], category: s.category,
      evidenceSummary: approved ? { status: 'verified', strength: strong < s.proofStrong ? 'strong' : 'moderate' } : { status: 'self_declared', strength: 'none' },
    });
  }
  return {
    hidden: { years, quality, rel, trueSkills, falseSkills, isNew },
    bookings: [], // the engine's input: closed bookings and reviews
    reviews: [],
    profile: {
      _id: `w${String(index).padStart(4, '0')}`,
      skills,
      experienceYears: emptyYears ? null : Math.round(Math.round(years) + (exaggerates ? extraYears : 0)),
      city: nearby ? s.nearbyCity : s.city,
      availability: statusFrom(status, s),
      verificationStatus: verified ? 'Verified' : 'Unverified',
      updatedAt: new Date(SIM_NOW.getTime() - updated * 365 * DAY_MS), // says nothing about fit: a random order
      reputation: null,
    },
  };
}

const statusFrom = (u, s) => (u < s.available ? 'Available' : u < s.available + s.busy ? 'Busy' : 'Offline');

// The true quality in a true skill, a part of it in every other skill (claimed or not).
export const abilityIn = (hidden, skillId, s = SIM) => (hidden.trueSkills.includes(skillId) ? 1 : s.otherSkillAbility) * hidden.quality;

// An accepted booking in one claimed skill: its outcome and perhaps a review, as the engines read them.
export function closeBooking(person, { skillId, at, id, rng }, s) {
  const { rel, trueSkills } = person.hidden;
  const [done, how, reviewed] = [rng.next(), rng.next(), rng.next()];
  const noise = rng.normal(0, s.starNoiseSd);
  const otherWorkers = rng.geometric(s.reviewerOtherWorkersMean);
  const auto = rng.next() < s.shareAuto;
  const completed = done < rel * (trueSkills.includes(skillId) ? 1 : s.falseClaimCompletion);
  const outcome = completed ? 'completed' : how < s.cancelEarly ? 'cancelled_by_worker_early' : how < s.cancelEarly + s.cancelLate ? 'cancelled_by_worker_late' : 'worker_no_show';
  person.bookings.push({ id, outcome, closedAt: at, customerId: `c-${id}`, skillId, accepted: true });
  if (completed && reviewed < s.reviewShare) {
    person.reviews.push({
      id: `r-${id}`, customerId: `c-${id}`, skillId, createdAt: at, hidden: false,
      stars: starsFrom(abilityIn(person.hidden, skillId, s), s.leniency, noise),
      completionMethod: auto ? 'auto' : 'both', reviewerOtherWorkers: otherWorkers,
    });
  }
  return completed;
}

function addHistory(person, seed, index, s, now) {
  const rng = stream(seed, 'history', index);
  if (person.hidden.isNew || person.profile.skills.length === 0) return;
  const count = 1 + rng.geometric(s.historyScale * (s.historyBase + s.historyQuality * person.hidden.quality));
  for (let j = 0; j < count; j += 1) {
    const at = daysAgo(rng.next() * s.historyDays, now);
    closeBooking(person, { skillId: rng.pick(person.profile.skills).skillId, at, id: `${person.profile._id}-${j}`, rng }, s);
  }
}

// A review exists only for a completed booking, so every fake review comes with one, from a fresh account.
function addFakeReviews(person, seed, index, s, now) {
  const rng = stream(seed, 'fake', index);
  if (!s.fake || rng.next() >= s.fake.share || person.hidden.quality >= s.fake.below) return;
  const { skillId } = rng.pick(person.profile.skills);
  for (let j = 0; j < s.fake.reviews; j += 1) {
    const id = `${person.profile._id}-fake${j}`;
    const at = daysAgo(rng.next() * s.fake.days, now);
    person.bookings.push({ id, outcome: 'completed', closedAt: at, customerId: `c-${id}`, skillId, accepted: true });
    person.reviews.push({ id: `r-${id}`, customerId: `c-${id}`, skillId, createdAt: at, hidden: false, stars: 5, completionMethod: 'both', reviewerOtherWorkers: 0 });
  }
}

export function createWorker(seed, index, settings, now = SIM_NOW) {
  const person = createPerson(seed, index, settings);
  addHistory(person, seed, index, settings, now);
  addFakeReviews(person, seed, index, settings, now);
  return person;
}

// ---- the platform's numbers, from the production engine ----
export function platformRate(workers) {
  let count = 0;
  let sum = 0;
  for (const w of workers) for (const r of w.reviews) { count += 1; sum += starsToEvidence(r.stars); }
  return platformBaseRate({ count, meanEvidence: count ? sum / count : null });
}
// A worker who never had a booking has no snapshot, as on the website.
export function refreshReputation(person, now, baseRate) {
  person.profile.reputation = person.bookings.length ? snapshotFrom({ reviews: person.reviews, closedBookings: person.bookings, now, baseRate }).snapshot : null;
}

// ---- jobs ----
export function createJob(seed, index, s = SIM) {
  const rng = stream(seed, 'job', index);
  const u = rng.next();
  let count = 0;
  for (let sum = s.jobSkillShares[0]; u >= sum && count < s.jobSkillShares.length - 1; sum += s.jobSkillShares[count]) count += 1;
  const job = {
    _id: `s${seed}-j${index}`, category: s.category, city: s.city, taskType: null, preferredDate: '2026-01-02', timeSlot: 'any', urgent: false,
    skills: rng.shuffle(s.skills).slice(0, count).map((skillId) => ({ skillId, name: NAMES[skillId] })),
  };
  return { job, query: toMatchingQuery(job) };
}

// The chance that the worker is free and willing; the rest of the true chance is ability and reliability.
export const acceptChance = ({ profile }, booked, s) => s.statusChance[profile.availability] * (booked ? s.bookedChance : 1) * (profile.city === s.city ? 1 : s.nearbyChance);

export function trueChance(person, needed, booked, changes = {}) {
  const s = { ...SIM, ...changes };
  const { hidden } = person;
  const ability = needed.length ? needed.reduce((sum, id) => sum + abilityIn(hidden, id, s), 0) / needed.length : hidden.quality;
  return ability * hidden.rel * acceptChance(person, booked, s);
}

/** { workers: [{ hidden, bookings, reviews, profile }], jobs: [{ job, query, booked: [boolean per worker] }], baseRate, newWorkerValue } */
export function simulateWorld({ seed, world = {}, workers: count = SIM.workers, jobs: jobCount = SIM.jobs }) {
  const s = { ...SIM, ...world };
  const workers = Array.from({ length: count }, (_, i) => createWorker(seed, i, s));
  const baseRate = platformRate(workers);
  for (const w of workers) refreshReputation(w, SIM_NOW, baseRate);
  const jobs = Array.from({ length: jobCount }, (_, j) => {
    const rng = stream(seed, 'booked', j);
    return { ...createJob(seed, j, s), booked: workers.map(() => rng.next() < s.bookedThen) };
  });
  return { workers, jobs, baseRate, newWorkerValue: newWorkerRank(baseRate) };
}
