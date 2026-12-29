// Module 7: "Best match" for one job. The only file of services/matching that reads the
// database; the order itself is pure (rank.js) and is the one the simulation tested.
//   1. candidates: the filter of "Workers for this job" (services/jobs/workersForJob.js: listed, not suspended, a skill in
//      the trade), at most CANDIDATE_LIMIT, then only workers of the same city or a nearby one
//   2. ONE query for their accepted bookings on the job's day (index workerUser, status)
//   3. rank, page, and answer from an explicit list of public fields
// Customers get reason codes with public facts and effect words; never a score, a weight, a contribution or an engine
// number, and never that a booking exists ("may be busy on that day"). Only admins see numbers (matchingForAdmin).
import Booking from '../../models/Booking.js';
import User from '../../models/User.js';
import WorkerProfile from '../../models/WorkerProfile.js';
import { JOB_RULES } from '../../config/jobRules.js';
import { MATCH_FACTORS, MATCH_METHODS, liveMatchMethod, nearbyCitiesOf } from '../../config/matching.js';
import { canonicalCity } from '../../config/regions.js';
import { DIRECTORY_SORT, PUBLIC_WORKER_FIELDS } from '../../controllers/workersController.js';
import { trusted } from '../booking/lifecycle.js';
import { toMatchingQuery } from '../jobs/matchingQuery.js';
import { candidateFilter } from '../jobs/workersForJob.js';
import { newWorkerRank } from '../reputation/matchingSignals.js';
import { currentBaseRate } from '../reputation/recompute.js';
import { matchCandidate } from './factors.js';
import { orderCandidates } from './rank.js';
import { explain } from './reasons.js';

// The parts of the reputation snapshot the engine needs, one path each (MongoDB refuses a parent next to its child).
// They are read here and never sent.
const ENGINE_FIELDS = [
  'updatedAt', 'reputation.engineVersion', 'reputation.baseRate', 'reputation.public.perSkill', 'reputation.score.expected',
  'reputation.reliability.expected', 'reputation.reliability.completed', 'reputation.reliability.workerCancelledEarly',
  'reputation.reliability.workerCancelledLate', 'reputation.reliability.noShows', 'reputation.reliability.acceptedTotal',
].join(' ');

const ADMIN_WORKERS = 50;
const round4 = (x) => Math.round(x * 1e4) / 1e4;
const inFactorOrder = (get) => Object.fromEntries(MATCH_FACTORS.map((k) => [k, round4(get(k))]));

// Accepted bookings on the job's day, by worker account: [{ timeSlot }]. Not the bookings made from this very job.
async function bookingsOnTheDay(job, workers) {
  const byUser = new Map();
  if (!job.preferredDate || workers.length === 0) return byUser;
  const found = await Booking.find({
    workerUser: trusted({ $in: workers.map((w) => w.user) }), status: 'accepted', preferredDate: job.preferredDate, jobRequest: trusted({ $ne: job._id }),
  }).select('workerUser timeSlot -_id').lean();
  for (const b of found) byUser.set(String(b.workerUser), [...(byUser.get(String(b.workerUser)) ?? []), { timeSlot: b.timeSlot }]);
  return byUser;
}

async function rankForJob(job, { method = liveMatchMethod(), nearby = true, filters = {} } = {}) {
  const query = toMatchingQuery(job);
  const [filter, baseRate] = await Promise.all([candidateFilter(job, filters), currentBaseRate()]);
  const found = await WorkerProfile.find(filter).select(`${PUBLIC_WORKER_FIELDS} ${ENGINE_FIELDS}`).sort(DIRECTORY_SORT.updated).limit(JOB_RULES.CANDIDATE_LIMIT).lean();
  const newWorkerValue = newWorkerRank(baseRate);
  const candidateOf = (worker, dayBookings) => matchCandidate({ query, worker, newWorkerValue, dayBookings });
  const inReach = found.filter((w) => { const { place } = candidateOf(w).facts; return place === 'same' || (nearby && place === 'nearby'); });
  const days = await bookingsOnTheDay(job, inReach);
  const order = orderCandidates(inReach.map((w) => candidateOf(w, days.get(String(w.user)))), method.weights, { jobId: job._id });
  return { ...order, method, query, baseRate, truncated: found.length >= JOB_RULES.CANDIDATE_LIMIT };
}

async function namesOf(entries) {
  const users = await User.find({ _id: trusted({ $in: entries.map((e) => e.candidate.worker.user) }) }).select('name').lean();
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  return (entry) => names.get(String(entry.candidate.worker.user)) ?? '';
}

// The card of the directory (PUBLIC_WORKER_FIELDS), written out field by field. A field that a stored profile does not
// have stays absent, as in the old list.
const pickFields = (source, fields) => Object.fromEntries(fields.filter((f) => source?.[f] !== undefined).map((f) => [f, source[f]]));
const CARD = ['_id', 'workerIdCode', 'occupation', 'category', 'experienceYears', 'hourlyRate', 'dailyRate', 'city', 'availability', 'verificationStatus', 'bio', 'languages', 'profileCompletion'];
function publicCard(worker, name) {
  const pub = worker.reputation?.public;
  return {
    ...pickFields(worker, CARD),
    skills: (worker.skills ?? []).map((s) => ({
      ...pickFields(s, ['skillId', 'name', 'category', 'custom']),
      ...(s.evidenceSummary ? { evidenceSummary: pickFields(s.evidenceSummary, ['status', 'approved', 'strength']) } : {}),
    })),
    user: { name },
    ...(pub ? { reputation: { public: pickFields(pub, ['ratingAverage', 'reviewCount', 'depth', 'completedJobs']) } } : {}),
  };
}

// GET /api/job-requests/:id/workers?sort=match — the same shape as the old list, plus `match` per worker and `matching`.
export async function matchWorkers(job, query = {}) {
  const { page = 1, limit = 20, nearby } = query;
  const ranked = await rankForJob(job, { nearby: nearby !== 'no', filters: query });
  const shown = ranked.list.slice((page - 1) * limit, page * limit);
  const nameOf = await namesOf(shown);
  return {
    workers: shown.map((entry) => {
      const { facts, worker } = entry.candidate;
      const { reasons, goodToKnow, factors } = explain(entry, { baseRate: ranked.baseRate, weightSum: ranked.weightSum });
      return {
        ...publicCard(worker, nameOf(entry)),
        // as in the old list: in the order of the worker's own skills
        matchedSkills: (worker.skills ?? []).filter((s) => ranked.query.skillIds.includes(s.skillId)).map((s) => ({ skillId: s.skillId, name: s.name })),
        sameCity: facts.place === 'same',
        match: { place: entry.place, group: entry.group, reasons, goodToKnow, factors, newWorkerPlace: entry.newWorkerPlace },
      };
    }),
    page,
    limit,
    total: ranked.list.length,
    sort: 'match',
    truncated: ranked.truncated,
    filter: { category: job.category, city: job.city, marketCity: ranked.query.marketCity, cityKnown: canonicalCity(job.city) !== null },
    matching: { method: ranked.method.id, methodName: ranked.method.name, newWorkerPlace: ranked.placed !== null, nearbyCities: nearbyCitiesOf(job.city) },
  };
}

// The record stored on a booking sent from a job (Booking.match): what the list looked like at that moment, so that real
// outcomes can test the model later. Only admins ever see it.
export async function matchRecordFor(job, profileId) {
  const { list, method } = await rankForJob(job);
  const entry = list.find((e) => e.candidate.id === String(profileId)) ?? null;
  return {
    method: method.id,
    modelId: method.modelId,
    place: entry?.place ?? null,
    considered: list.length,
    newWorkerPlace: entry?.newWorkerPlace ?? false,
    factors: entry ? inFactorOrder((k) => entry.candidate.values[k]) : null,
  };
}

// The record never blocks a request: each of its two steps has its own safety net, and the booking is saved
// between them, without the record. The log names the job and the kind of error only, never the message (it can hold data).
const logNoRecord = (job, err) => console.error(`[matching] no match record for ${job.code}: ${err?.name ?? 'error'}`);

// Step 1, before the booking exists: the list at that moment, or null.
export async function safeMatchRecord(job, profileId) {
  try {
    return await matchRecordFor(job, profileId);
  } catch (err) {
    logNoRecord(job, err);
    return null;
  }
}

// Step 2, after the booking is saved: adds the record (checked against the schema), or leaves the booking without one.
export async function saveMatchRecord(job, bookingId, record) {
  if (!record) return;
  try {
    await Booking.updateOne({ _id: bookingId }, { $set: { match: record } }, { runValidators: true, timestamps: false });
  } catch (err) {
    logNoRecord(job, err);
  }
}

// GET /api/admin/job-requests/:id/matching — the numbers behind the order (admins only; names and Worker IDs only).
export async function matchingForAdmin(job, which = 'live') {
  const live = liveMatchMethod();
  const method = which === 'live' ? live : Object.values(MATCH_METHODS).find((m) => m.kind === which);
  const ranked = await rankForJob(job, { method });
  const shown = ranked.list.slice(0, ADMIN_WORKERS);
  const nameOf = await namesOf(shown);
  return {
    job: { _id: job._id, code: job.code },
    method: method.id,
    methodName: method.name,
    kind: method.kind,
    modelId: method.modelId,
    live: method === live,
    weights: { ...method.weights },
    means: inFactorOrder((k) => ranked.means[k]),
    considered: ranked.list.length,
    truncated: ranked.truncated,
    workers: shown.map((entry) => ({
      place: entry.place,
      group: entry.group,
      name: nameOf(entry),
      workerIdCode: entry.candidate.worker.workerIdCode,
      values: inFactorOrder((k) => entry.candidate.values[k]),
      contributions: inFactorOrder((k) => entry.contributions[k]),
      score: round4(entry.score),
      newWorkerPlace: entry.newWorkerPlace,
    })),
  };
}
