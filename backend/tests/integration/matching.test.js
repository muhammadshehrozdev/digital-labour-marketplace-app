// Module 7: Best match through the real API with an in-memory MongoDB. Synthetic accounts and texts only.
import { describe, test, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import mongoose from 'mongoose';
import { createApp } from '../../app.js';
import Booking from '../../models/Booking.js';
import JobRequest from '../../models/JobRequest.js';
import Notification from '../../models/Notification.js';
import User from '../../models/User.js';
import WorkerProfile from '../../models/WorkerProfile.js';
import { LIVE_MATCH_METHOD, MATCH_FACTORS, MATCH_METHODS } from '../../config/matching.js';
import { skillById } from '../../config/skillTaxonomy.js';
import { matchRecordFor } from '../../services/matching/matchWorkers.js';
import { startTestDb, stopTestDb } from '../helpers/testDb.js';
import { api, uniqueEmail } from '../helpers/api.js';
import { act, allKeys, makeAdmin, makeCustomer, makeWorker, nextPhone, tomorrowPkt } from '../helpers/module4.js';
import { makeSnapshot } from '../helpers/matching.js';

const FORBIDDEN = ['score', 'weight', 'weights', 'contribution', 'contributions', 'expected', 'uncertainty', 'cautious', 'reliability', 'value', 'values', 'means', 'baseRate', 'acceptedTotal', 'perSkill', 'modelId', 'booking', 'budget',
  'phone', 'whatsappNumber', 'email', 'address', 'emergencyContact', 'cnicHash', 'cnicEncrypted', 'cnicOnFile', 'password', 'updatedAt'];
const BUDGET = 98765; // appears nowhere else

let app;
let admin;
let customer;
let workerLogin; // a worker who can log in
const as = (who) => api(app, who.cookie);

// A listed worker written directly to the database (no login needed).
let seq = 0;
async function addWorker({ name, skills = ['plumb_leak', 'plumb_geyser'], proof = {}, city = 'Rawalpindi', reputation = null, ...profile } = {}) {
  seq += 1;
  const user = await User.create({ name: name ?? `Worker ${seq} (synthetic)`, email: uniqueEmail('m7'), phone: nextPhone(), password: 'x'.repeat(20), role: 'worker' });
  const p = await WorkerProfile.create({
    user: user._id, occupation: 'Plumber', category: 'plumbing_sanitary', city, availability: 'Available', hourlyRate: 500 + seq, bio: 'bio (synthetic)', reputation,
    skills: skills.map((id) => ({ skillId: id, name: skillById(id).name, category: skillById(id).category, addedVia: 'manual', evidenceSummary: proof[id] ? { status: proof[id] === 'disputed' ? 'disputed' : 'verified', approved: 1, strength: proof[id] === 'disputed' ? 'weak' : proof[id] } : {} })),
    ...profile,
  });
  return { user, profile: p, code: p.workerIdCode };
}
const jobBody = (extra = {}) => ({
  description: 'Bathroom ka nalka tapak raha hai (synthetic)', inputMode: 'text', category: 'plumbing_sanitary', skills: ['plumb_leak', 'plumb_geyser'], taskType: 'repair',
  city: 'Rawalpindi', area: 'Satellite Town', preferredDate: tomorrowPkt(), timeSlot: 'morning', urgent: false, budget: { amount: BUDGET, unit: 'job' }, ...extra,
});
async function newJob(extra, who = customer) {
  const res = await as(who).post('/api/job-requests').send(jobBody(extra));
  if (res.status !== 201) throw new Error(`job failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.job;
}
const list = (job, query = '', who = customer) => as(who).get(`/api/job-requests/${job._id}/workers?sort=match${query}`);
const codes = (res) => res.body.workers.map((w) => w.workerIdCode);
const reasonCodes = (w) => w.match.reasons.map((r) => r.code);
async function acceptedOn(worker, preferredDate, timeSlot, extra = {}) {
  await Booking.collection.insertOne({
    code: `BK-T-${(seq += 1)}`, customer: new mongoose.Types.ObjectId(), worker: worker.profile._id, workerUser: worker.user._id, skillId: 'plumb_leak', preferredDate, timeSlot,
    scheduledStart: new Date(), city: 'Rawalpindi', area: 'x', status: 'accepted', createdAt: new Date(), ...extra,
  });
}

const w = {};
beforeAll(async () => {
  await startTestDb();
  app = createApp();
  admin = await makeAdmin(app);
  workerLogin = await makeWorker(app, { skills: ['elec_wiring'], city: 'Lahore' });
  w.best = await addWorker({ name: 'Best Fit (synthetic)', proof: { plumb_leak: 'strong' }, experienceYears: 12, verificationStatus: 'Verified', reputation: makeSnapshot({ expected: 0.9, reliability: 0.9, perSkill: { plumb_leak: 4, plumb_geyser: 2, plumb_pump: 2 }, reviewCount: 5, ratingAverage: 4.6 }) });
  w.nearby = await addWorker({ name: 'Nearby Half (synthetic)', skills: ['plumb_leak'], proof: { plumb_leak: 'moderate' }, city: 'Islamabad', availability: 'Busy', experienceYears: 4 });
  w.trade = await addWorker({ name: 'Trade Only (synthetic)', skills: ['plumb_pump'], experienceYears: 15, verificationStatus: 'Verified', reputation: makeSnapshot({ expected: 0.95, reliability: 0.9, perSkill: { plumb_pump: 8 }, reviewCount: 6, ratingAverage: 4.8 }) });
  w.busy = await addWorker({ name: 'New Busy (synthetic)', city: 'Pindi', availability: 'Busy', experienceYears: 2 });
  w.lahore = await addWorker({ city: 'Lahore' });
  w.suspended = await addWorker();
  await User.updateOne({ _id: w.suspended.user._id }, { $set: { status: 'suspended' } });
}, 180000);
afterAll(stopTestDb);
beforeEach(async () => { customer = await makeCustomer(app); });

describe('GET /api/job-requests/:id/workers?sort=match', () => {
  test('the order of the worked example, the places, the groups and the reasons', async () => {
    const res = await list(await newJob());
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(codes(res)).toEqual([w.best, w.busy, w.nearby, w.trade].map((x) => x.code));
    expect(res.body.workers.map((x) => [x.match.place, x.match.group, x.sameCity])).toEqual([[1, 1, true], [2, 1, true], [3, 1, false], [4, 2, true]]);
    const [best, , nearby, trade] = res.body.workers;
    expect(reasonCodes(best).slice(0, 2)).toEqual(['skill_all', 'same_city']);
    expect(reasonCodes(best).length).toBeLessThanOrEqual(5);
    expect(best.match.factors.map((f) => f.key)).toEqual([...MATCH_FACTORS]);
    expect(best.match.factors.find((f) => f.key === 'history').fact).toEqual({ code: 'history_skill', params: { count: 6 } });
    expect(reasonCodes(nearby).slice(0, 2)).toEqual(['skill_some', 'nearby_city']);
    expect(nearby.match.reasons[1].params).toEqual({ city: 'Islamabad' });
    expect(nearby.match.goodToKnow.map((g) => g.code)).toEqual(['busy', 'missing_skills']);
    expect(reasonCodes(trade)[0]).toBe('trade_only');
    expect(res.body).toMatchObject({ page: 1, limit: 20, total: 4, sort: 'match', truncated: false, filter: { category: 'plumbing_sanitary', city: 'Rawalpindi', marketCity: 'Rawalpindi', cityKnown: true } });
    expect(res.body.matching).toEqual({ method: LIVE_MATCH_METHOD, methodName: MATCH_METHODS[LIVE_MATCH_METHOD].name, newWorkerPlace: false, nearbyCities: ['Islamabad', 'Taxila', 'Wah Cantt'] });
  });

  test('no number of the engine, no booking, no budget and no private field anywhere in the answer', async () => {
    const res = await list(await newJob());
    const keys = allKeys(res.body);
    for (const k of FORBIDDEN) expect([k, keys.has(k)]).toEqual([k, false]);
    expect(JSON.stringify(res.body)).not.toContain(String(BUDGET));
    // every number in the reasons is a count, a number of years or the place
    const numbers = JSON.stringify(res.body.workers.map((x) => x.match)).match(/-?\d+\.\d+/g);
    expect(numbers).toBeNull();
    expect(new Set(res.body.workers.flatMap((x) => x.match.factors.map((f) => f.effect)))).toEqual(new Set(['raises_a_lot', 'raises', 'little', 'lowers'].filter((e) => JSON.stringify(res.body).includes(`"${e}"`))));
  });

  test('today’s fields keep their shape: a card of Best match equals the card of the old list, plus "match"', async () => {
    const job = await newJob();
    const old = (await as(customer).get(`/api/job-requests/${job._id}/workers`)).body;
    const res = await list(job);
    expect(old.sort).toBe('updated');
    expect(old.workers.some((x) => 'match' in x)).toBe(false);
    expect('matching' in old).toBe(false);
    for (const card of old.workers) {
      const { match, ...rest } = res.body.workers.find((x) => x.workerIdCode === card.workerIdCode);
      expect(match).toBeTruthy();
      expect(rest).toEqual(card);
    }
    for (const key of Object.keys(old)) expect(res.body).toHaveProperty(key);
  });

  test('the four old orders list the same city only, whatever "nearby" says', async () => {
    const job = await newJob();
    for (const sort of ['updated', 'experience', 'evidence', 'track_record']) {
      const res = await as(customer).get(`/api/job-requests/${job._id}/workers?sort=${sort}&nearby=no`);
      expect([sort, res.status, codes(res).sort()]).toEqual([sort, 200, [w.best, w.trade, w.busy].map((x) => x.code).sort()]);
      expect(res.body.workers.every((x) => x.sameCity === true && !('match' in x))).toBe(true);
    }
  });

  test('nearby=no, the filters, paging and bad values', async () => {
    const job = await newJob();
    const same = await list(job, '&nearby=no');
    expect(codes(same)).toEqual([w.best, w.busy, w.trade].map((x) => x.code));
    expect(same.body.matching.nearbyCities).toEqual(['Islamabad', 'Taxila', 'Wah Cantt']); // the switch stays on the page
    expect(codes(await list(job, '&identity=verified'))).toEqual([w.best, w.trade].map((x) => x.code));
    expect(codes(await list(job, '&availability=Busy'))).toEqual([w.busy, w.nearby].map((x) => x.code));
    expect(codes(await list(job, '&skills=verified'))).toEqual([w.best, w.nearby].map((x) => x.code));
    const page2 = await list(job, '&limit=2&page=2');
    expect([codes(page2), page2.body.total, page2.body.workers.map((x) => x.match.place)]).toEqual([[w.nearby, w.trade].map((x) => x.code), 4, [3, 4]]);
    expect((await list(job, '&nearby=yes')).status).toBe(400);
    expect((await as(customer).get('/api/workers?sort=match')).body.code).toBe('SORT_INVALID'); // this route only
  });

  test('an unknown city: its own name only, no nearby cities; an empty list is an empty list', async () => {
    const res = await list(await newJob({ city: 'Chak 45' }));
    expect(res.body).toMatchObject({ workers: [], total: 0, matching: { newWorkerPlace: false, nearbyCities: [] } });
  });

  test('workers 403, another customer 404, not logged in 401, a closed job JOB_NOT_OPEN', async () => {
    const job = await newJob();
    expect((await list(job, '', workerLogin)).status).toBe(403);
    expect((await list(job, '', await makeCustomer(app))).status).toBe(404);
    expect((await api(app).get(`/api/job-requests/${job._id}/workers?sort=match`)).status).toBe(401);
    await as(customer).post(`/api/job-requests/${job._id}/close`).send({ reason: 'other' });
    const closed = await list(job);
    expect([closed.status, closed.body.code]).toEqual([409, 'JOB_NOT_OPEN']);
  });

  test('an accepted booking at the same time: "may be busy", nothing about the booking; another time, another day or a request: nothing', async () => {
    const x = await addWorker({ name: 'Day Check (synthetic)', city: 'Jhelum' });
    const job = await newJob({ city: 'Jhelum' });
    const points = async () => (await list(job)).body.workers.find((y) => y.workerIdCode === x.code).match;
    await acceptedOn(x, job.preferredDate, 'evening');
    await acceptedOn(x, '2020-01-01', 'morning');
    await acceptedOn(x, job.preferredDate, 'morning', { status: 'requested' });
    await acceptedOn(x, job.preferredDate, 'morning', { jobRequest: new mongoose.Types.ObjectId(job._id) }); // this very job
    expect((await points()).goodToKnow).toEqual([]);
    await acceptedOn(x, job.preferredDate, 'any');
    const after = await points();
    expect(after.goodToKnow).toEqual([{ code: 'day_maybe_busy', params: {} }]);
    expect(after.reasons.map((r) => r.code)).not.toContain('available');
  });

  test('the new-worker place: a suitable new worker at place 5, the same one after a reload and across pages', async () => {
    const city = 'Quetta';
    const settled = await Promise.all(Array.from({ length: 6 }, (_, i) => addWorker({ city, experienceYears: 12, verificationStatus: 'Verified', reputation: makeSnapshot({ expected: 0.95 - i / 50, reliability: 0.9, perSkill: { plumb_leak: 5 }, reviewCount: 4, ratingAverage: 4.5 }) })));
    const fresh = [await addWorker({ city }), await addWorker({ city })];
    const job = await newJob({ city });
    const res = await list(job);
    const fifth = res.body.workers[4];
    expect(fresh.map((x) => x.code)).toContain(fifth.workerIdCode);
    expect(fifth.match).toMatchObject({ place: 5, newWorkerPlace: true });
    expect(res.body.matching.newWorkerPlace).toBe(true);
    expect(res.body.workers.filter((x) => x.match.newWorkerPlace)).toHaveLength(1);
    expect(res.body.workers.slice(0, 4).every((x) => settled.some((s) => s.code === x.workerIdCode))).toBe(true);
    expect(codes(await list(job))).toEqual(codes(res));
    const pages = await Promise.all([1, 2, 3].map((p) => list(job, `&limit=3&page=${p}`)));
    expect(pages.flatMap(codes)).toEqual(codes(res));
    expect(pages.every((p) => p.body.matching.newWorkerPlace)).toBe(true);
  });

  test('a new worker with a disputed proof in the trade never gets place 5, whether the job names skills or not', async () => {
    const city = 'Sialkot';
    await Promise.all(Array.from({ length: 6 }, (_, i) => addWorker({ city, experienceYears: 12, verificationStatus: 'Verified', reputation: makeSnapshot({ expected: 0.95 - i / 50, reliability: 0.9, perSkill: { plumb_leak: 5 }, reviewCount: 4, ratingAverage: 4.5 }) })));
    const questioned = await addWorker({ city, skills: ['plumb_leak', 'plumb_geyser', 'plumb_pump'], proof: { plumb_pump: 'disputed' } });
    const jobs = [await newJob({ city }), await newJob({ city, skills: [] })];
    for (const job of jobs) {
      const res = await list(job);
      expect(codes(res)).toHaveLength(7);
      expect(codes(res)[6]).toBe(questioned.code); // still in the list, at the place of the score
      expect([res.body.matching.newWorkerPlace, res.body.workers.some((x) => x.match.newWorkerPlace)]).toEqual([false, false]);
    }
    const clean = await addWorker({ city });
    for (const job of jobs) expect((await list(job)).body.workers[4]).toMatchObject({ workerIdCode: clean.code, match: { place: 5, newWorkerPlace: true } });
  });
});

describe('the match record on a booking', () => {
  const send = (job, worker, who = customer) => as(who).post(`/api/job-requests/${job._id}/request`).send({ jobVersion: job.version, workerIdCode: worker.code, skillId: worker.skill ?? 'plumb_leak', preferredDate: tomorrowPkt(), timeSlot: 'morning' });

  test('saved with the place and the nine values; hidden from the customer and the worker; an admin sees it', async () => {
    const login = { ...(await makeWorker(app, { name: 'Peshawar Plumber (synthetic)', skills: ['plumb_leak'], city: 'Peshawar' })), skill: 'plumb_leak' };
    const job = await newJob({ city: 'Peshawar' });
    const res = await send(job, login);
    expect(res.status).toBe(201);
    const saved = await Booking.findById(res.body.booking._id).lean();
    expect(saved.match).toMatchObject({ method: LIVE_MATCH_METHOD, modelId: MATCH_METHODS[LIVE_MATCH_METHOD].modelId, place: 1, considered: 1, newWorkerPlace: false });
    expect(Object.keys(saved.match.factors)).toEqual([...MATCH_FACTORS]);
    expect(saved.match.factors).toMatchObject({ skill: 0.5, experience: 0.4, location: 1, availability: 1, identity: 0, reliability: 0.5 });
    await act(app, login, saved._id, 'accept');
    const seen = [res.body, (await as(customer).get(`/api/bookings/${saved._id}`)).body, (await as(customer).get('/api/bookings/mine')).body, (await as(customer).get(`/api/job-requests/${job._id}`)).body,
      (await as(login).get(`/api/bookings/${saved._id}`)).body, (await as(login).get('/api/bookings/mine?as=worker')).body];
    for (const body of seen) expect([allKeys(body).has('match'), allKeys(body).has('considered'), allKeys(body).has('factors')]).toEqual([false, false, false]);
    const forAdmin = (await as(admin).get(`/api/admin/bookings/${saved._id}`)).body.booking;
    expect(forAdmin.match).toEqual(JSON.parse(JSON.stringify(saved.match)));
    expect(allKeys((await as(admin).get('/api/admin/bookings')).body).has('match')).toBe(false); // the detail only
  });

  test('a worker who is not in the list: place null, no values', async () => {
    const job = await newJob({ city: 'Rawalpindi' });
    const res = await send(job, w.lahore);
    expect(res.status).toBe(201);
    const saved = await Booking.findById(res.body.booking._id).lean();
    expect(saved.match).toMatchObject({ place: null, newWorkerPlace: false, factors: null });
    expect(saved.match.considered).toBeGreaterThan(3);
  });

  test('a booking without a job, and older bookings, have no "match" at all', async () => {
    const res = await as(customer).post('/api/bookings').send({ workerIdCode: w.best.code, skillId: 'plumb_leak', preferredDate: tomorrowPkt(), timeSlot: 'morning', city: 'Rawalpindi', area: 'Saddar', description: '' });
    expect(res.status).toBe(201);
    expect('match' in (await Booking.findById(res.body.booking._id).lean())).toBe(false);
    expect('match' in (await Booking.findById(res.body.booking._id)).toObject()).toBe(false);
    expect('match' in (await as(admin).get(`/api/admin/bookings/${res.body.booking._id}`)).body.booking).toBe(false);
  });

  test('an error in the matching never blocks the request, and the log has no personal data', async () => {
    const job = await newJob();
    const real = WorkerProfile.find.bind(WorkerProfile);
    const find = vi.spyOn(WorkerProfile, 'find').mockImplementation((filter, ...rest) => { if (filter?.['skills.category']) throw new Error('0300-1234567 secret'); return real(filter, ...rest); });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await send(job, w.best);
    const logged = log.mock.calls.flat().map(String).join(' ');
    find.mockRestore();
    log.mockRestore();
    expect(res.status).toBe(201);
    expect('match' in (await Booking.findById(res.body.booking._id).lean())).toBe(false);
    expect(logged).toContain(job.code);
    expect(logged).not.toMatch(/secret|0300/);
  });

  // The record is written after the booking, inside the safety net: nothing about it can stop a request.
  describe('an error while the record is SAVED never blocks the request either', () => {
    async function sendAndRead(job, worker) {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      const res = await send(job, worker);
      const logged = log.mock.calls.flat().map(String).join(' ');
      log.mockRestore();
      expect([res.status, res.body.code ?? null]).toEqual([201, null]);
      const saved = await Booking.findById(res.body.booking._id).lean();
      expect(saved).toMatchObject({ status: 'requested', jobCode: job.code });
      expect('match' in saved).toBe(false);
      expect((await as(customer).get(`/api/job-requests/${job._id}`)).body.job.state).toBe('requested');
      expect(await Notification.countDocuments({ user: worker.user._id, type: 'booking_requested' })).toBe(1);
      expect(logged).toContain(job.code);
      return logged;
    }

    test('a damaged number in the stored snapshot makes the record invalid', async () => {
      const broken = await addWorker({ city: 'Sukkur', name: 'Damaged Snapshot (synthetic)', reputation: makeSnapshot({ expected: 0.8, reliability: 0.9, perSkill: { plumb_leak: 3 } }) });
      await WorkerProfile.collection.updateOne({ _id: broken.profile._id }, { $set: { 'reputation.reliability.expected': 1.5 } });
      const logged = await sendAndRead(await newJob({ city: 'Sukkur' }), broken);
      expect(logged).toContain('ValidationError');
      expect(logged).not.toMatch(/1\.5|Damaged/);
    });

    test('the database refuses the write; the log has no personal data', async () => {
      const worker = await addWorker({ city: 'Bahawalpur' });
      const write = vi.spyOn(Booking, 'updateOne').mockRejectedValue(new Error('0300-1234567 secret'));
      try {
        expect(await sendAndRead(await newJob({ city: 'Bahawalpur' }), worker)).not.toMatch(/secret|0300/);
        expect(write).toHaveBeenCalledTimes(1);
      } finally {
        write.mockRestore();
      }
    });
  });

  test('the record is the list the customer had: the same place as in the answer', async () => {
    const job = await newJob();
    const shown = (await list(job)).body.workers;
    const raw = await JobRequest.findById(job._id).lean();
    for (const x of shown) {
      const { _id } = await WorkerProfile.findOne({ workerIdCode: x.workerIdCode }).select('_id').lean();
      expect(await matchRecordFor(raw, _id)).toMatchObject({ place: x.match.place, newWorkerPlace: x.match.newWorkerPlace, considered: shown.length });
    }
  });
});

describe('GET /api/admin/job-requests/:id/matching', () => {
  const url = (job, q = '') => `/api/admin/job-requests/${job._id}/matching${q}`;

  test('the numbers behind the order: weights, means, nine values and contributions, score', async () => {
    const job = await newJob();
    const res = await as(admin).get(url(job));
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const live = MATCH_METHODS[LIVE_MATCH_METHOD];
    expect(res.body).toMatchObject({ job: { code: job.code }, method: live.id, kind: live.kind, modelId: live.modelId, live: true, weights: live.weights });
    const shown = (await list(job)).body.workers;
    expect(res.body.workers.map((x) => [x.workerIdCode, x.place, x.group])).toEqual(shown.map((x) => [x.workerIdCode, x.match.place, x.match.group]));
    expect(res.body.considered).toBe(shown.length);
    for (const x of res.body.workers) {
      expect(Object.keys(x).sort()).toEqual(['contributions', 'group', 'name', 'newWorkerPlace', 'place', 'score', 'values', 'workerIdCode']);
      expect(Object.values(x.contributions).reduce((s, c) => s + c, 0)).toBeCloseTo(x.score - MATCH_FACTORS.reduce((s, k) => s + live.weights[k] * res.body.means[k], 0), 2);
    }
    const keys = allKeys(res.body);
    for (const k of ['phone', 'email', 'budget', 'description', 'area', 'whatsappNumber', 'cnicOnFile', 'bio', 'hourlyRate']) expect([k, keys.has(k)]).toEqual([k, false]);
    expect(JSON.stringify(res.body)).not.toMatch(new RegExp(`${BUDGET}|0300\\d{7}|nalka`));
  });

  test('formula and trained, by name; the formula gives the worked example', async () => {
    const job = await newJob();
    const formula = (await as(admin).get(url(job, '?method=formula'))).body;
    expect([formula.method, formula.workers.find((x) => x.name === 'Best Fit (synthetic)').values.history]).toEqual(['match-formula-1', 0.6842]);
    const trained = (await as(admin).get(url(job, '?method=trained'))).body;
    expect([trained.method, trained.modelId]).toEqual(['match-logistic-1', MATCH_METHODS['match-logistic-1'].modelId]);
    expect([formula.live, trained.live].filter(Boolean)).toHaveLength(1);
    expect((await as(admin).get(url(job, '?method=stars'))).status).toBe(400);
  });

  test('any job state; admins only; an unknown job 404', async () => {
    const job = await newJob();
    await as(customer).post(`/api/job-requests/${job._id}/close`).send({ reason: 'other' });
    expect((await as(admin).get(url(job))).status).toBe(200);
    expect((await as(customer).get(url(job))).status).toBe(403);
    expect((await as(workerLogin).get(url(job))).status).toBe(403);
    expect((await as(admin).get(url({ _id: new mongoose.Types.ObjectId() }))).body.code).toBe('JOB_NOT_FOUND');
  });
});

describe('500 candidates', () => {
  test('one answer in an acceptable time', async () => {
    const n = 500;
    const users = Array.from({ length: n }, (_, i) => ({ _id: new mongoose.Types.ObjectId(), name: `Many ${i} (synthetic)`, email: `many${i}@example.com`, phone: '03000000000', password: 'x', role: 'worker', status: 'active' }));
    await User.collection.insertMany(users);
    const ids = ['ac_service', 'ac_install', 'ac_fridge'];
    await WorkerProfile.collection.insertMany(users.map((u, i) => ({
      user: u._id, workerIdCode: `DLM-2099-${String(i).padStart(6, '0')}`, occupation: 'AC technician', category: 'ac_appliance_repair', city: i % 3 ? 'Rawalpindi' : 'Islamabad', availability: 'Available', verificationStatus: 'Unverified',
      experienceYears: i % 20, updatedAt: new Date(1.7e12 + i), createdAt: new Date(), skills: ids.map((id) => ({ skillId: id, name: id, category: 'ac_appliance_repair', addedVia: 'manual', evidenceSummary: { status: 'self_declared', approved: 0, strength: 'none' } })),
      reputation: i % 2 ? makeSnapshot({ expected: 0.6 + (i % 30) / 100, perSkill: { [ids[0]]: i % 9 }, reviewCount: 1, ratingAverage: 4 }) : null,
    })));
    const job = await newJob({ category: 'ac_appliance_repair', skills: [ids[0]] });
    await list(job); // warm up
    const times = [];
    for (let i = 0; i < 5; i += 1) { const t = performance.now(); const res = await list(job); times.push(performance.now() - t); expect([res.body.total, res.body.truncated]).toEqual([500, true]); }
    const median = times.sort((a, b) => a - b)[2];
    console.log(`Best match with 500 candidates: median ${Math.round(median)} ms (in-memory test database)`);
    expect(median).toBeLessThan(1500);
  }, 60000);
});
