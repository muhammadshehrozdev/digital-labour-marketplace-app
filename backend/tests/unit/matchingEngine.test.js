// Module 7: the matching engine (services/matching/, pure functions).
import { describe, test, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { FORMULA_WEIGHTS, MATCH_FACTORS, NEARBY_CITY_PAIRS, NEW_WORKER_PLACE, areNearby, nearbyCitiesOf } from '../../config/matching.js';
import { CITY_REGIONS } from '../../config/regions.js';
import { SKILLS } from '../../config/skillTaxonomy.js';
import { newWorkerRank } from '../../services/reputation/matchingSignals.js';
import { contributionsOf, effectWord, factorMeans, sumOfWeights, weightedScore } from '../../services/matching/score.js';
import { orderCandidates } from '../../services/matching/rank.js';
import { explain } from '../../services/matching/reasons.js';
import { createRng } from '../../evaluation/reputation/rng.js';
import { EXAMPLE, candidate, makeJob, makeSkill, makeSnapshot } from '../helpers/matching.js';

const r4 = (x) => Math.round(x * 1e4) / 1e4;
const values = (worker, job, extra) => candidate(worker, job, extra).values;
const order = (list, opts = {}) => orderCandidates(list, FORMULA_WEIGHTS, { jobId: 'job-1', ...opts });
const ids = (result) => result.list.map((e) => e.candidate.id);

describe('the formula weights', () => {
  test('nine named factors, the weights add up to 1', () => {
    expect(MATCH_FACTORS).toEqual(['skill', 'evidence', 'history', 'experience', 'reputation', 'reliability', 'location', 'availability', 'identity']);
    expect(Object.keys(FORMULA_WEIGHTS)).toEqual([...MATCH_FACTORS]);
    expect(FORMULA_WEIGHTS).toEqual({ skill: 0.3, evidence: 0.12, history: 0.1, experience: 0.06, reputation: 0.14, reliability: 0.08, location: 0.06, availability: 0.1, identity: 0.04 });
    expect(sumOfWeights(FORMULA_WEIGHTS)).toBeCloseTo(1, 12);
  });
});

describe('the nine factors', () => {
  test('skill: the share of the needed skills; 1 for everyone when the job names none', () => {
    expect(values({}).skill).toBe(1);
    expect(values({ skills: [makeSkill('plumb_leak')] }).skill).toBe(0.5);
    expect(values({ skills: [makeSkill('plumb_pump')] }).skill).toBe(0);
    expect(values({ skills: [makeSkill('plumb_pump')] }, makeJob({ skills: [] })).skill).toBe(1);
  });

  test('evidence: the mean strength over the needed skills; disputed proof and a skill not offered count 0', () => {
    expect(values({ skills: [makeSkill('plumb_leak', 'strong'), makeSkill('plumb_geyser', 'weak')] }).evidence).toBeCloseTo((1 + 1 / 3) / 2, 12);
    expect(values({ skills: [makeSkill('plumb_leak', 'moderate')] }).evidence).toBeCloseTo(1 / 3, 12);
    expect(values({ skills: [makeSkill('plumb_leak', 'disputed'), makeSkill('plumb_geyser', 'pending')] }).evidence).toBe(0);
    expect(values({ skills: [makeSkill('plumb_leak'), makeSkill('plumb_pump', 'strong')] }).evidence).toBe(0); // proof of another skill
  });

  test('evidence without needed skills: the best value among the worker’s skills of the trade only', () => {
    const job = makeJob({ skills: [] });
    expect(values({ skills: [makeSkill('plumb_leak', 'weak'), makeSkill('plumb_pump', 'moderate'), makeSkill('elec_wiring', 'strong', 'electrical_solar')] }, job).evidence).toBeCloseTo(2 / 3, 12);
    expect(values({ skills: [makeSkill('plumb_leak', 'disputed')] }, job).evidence).toBe(0);
  });

  test('history: h / (h + 3), jobs in the needed skills count fully, all others a quarter', () => {
    expect(values({ reputation: makeSnapshot({ perSkill: { plumb_leak: 6, plumb_pump: 2 } }) }).history).toBeCloseTo(6.5 / 9.5, 12);
    expect(values({ reputation: makeSnapshot({ perSkill: { plumb_pump: 8 } }) }).history).toBeCloseTo(2 / 5, 12);
    expect(values({}).history).toBe(0);
    // no needed skills: the jobs in the trade count fully
    const mixed = { skills: [makeSkill('plumb_leak'), makeSkill('elec_wiring', 'none', 'electrical_solar')], reputation: makeSnapshot({ perSkill: { plumb_leak: 3, elec_wiring: 4 } }) };
    expect(values(mixed, makeJob({ skills: [] })).history).toBeCloseTo(4 / 7, 12);
  });

  test('experience: ten years or more is 1, an empty field 0', () => {
    expect([0, 5, 10, 25, null, undefined].map((y) => values({ experienceYears: y }).experience)).toEqual([0, 0.5, 1, 1, 0, 0]);
  });

  test('reputation: the expected value; without a snapshot exactly the number "Best track record" uses', () => {
    expect(values({ reputation: makeSnapshot({ expected: 0.91 }) }).reputation).toBe(0.91);
    expect(values({}, makeJob(), { newWorkerValue: newWorkerRank(0.77) }).reputation).toBeCloseTo(0.77, 12);
  });

  test('reliability: the expected value, 0.5 without bookings', () => {
    expect(values({ reputation: makeSnapshot({ reliability: 0.85 }) }).reliability).toBe(0.85);
    expect(values({}).reliability).toBe(0.5);
  });

  test('location: same city 1 ("Pindi" is Rawalpindi), nearby city 0.5, elsewhere or empty 0', () => {
    expect(['Rawalpindi', 'pindi', 'Islamabad', 'Lahore', ''].map((city) => values({ city }).location)).toEqual([1, 1, 0.5, 0, 0]);
    expect(values({ city: 'Chak 45' }, makeJob({ city: 'chak45' })).location).toBe(1); // an unknown city matches its own name only
  });

  test('availability: Available 1, Busy 0.5 (0.25 when urgent), Offline 0', () => {
    expect(['Available', 'Busy', 'Offline'].map((availability) => values({ availability }).availability)).toEqual([1, 0.5, 0]);
    expect(['Available', 'Busy', 'Offline'].map((availability) => values({ availability }, makeJob({ urgent: true })).availability)).toEqual([1, 0.25, 0]);
  });

  test('availability: halved by an accepted booking at the same time of the job’s day', () => {
    const at = (timeSlot, bookingSlot) => values({}, makeJob({ preferredDate: '2026-12-30', timeSlot }), { dayBookings: [{ timeSlot: bookingSlot }] }).availability;
    expect(at('morning', 'morning')).toBe(0.5);
    expect(at('morning', 'evening')).toBe(1);
    expect(at('any', 'evening')).toBe(0.5);
    expect(at('morning', 'any')).toBe(0.5);
    expect(at(null, 'evening')).toBe(0.5);
    // a job without a day: no such check
    expect(values({}, makeJob({ timeSlot: 'morning' }), { dayBookings: [{ timeSlot: 'morning' }] }).availability).toBe(1);
  });

  test('identity: only "Verified" counts', () => {
    expect(['Verified', 'Pending', 'Rejected', 'Unverified'].map((verificationStatus) => values({ verificationStatus }).identity)).toEqual([1, 0, 0, 0]);
  });
});

describe('the worked example', () => {
  const list = Object.values(EXAMPLE).map((w) => candidate(w));
  const result = order(list);
  const by = Object.fromEntries(result.list.map((e) => [e.candidate.id, e]));

  test('the nine values of each worker', () => {
    const row = (id) => MATCH_FACTORS.map((k) => r4(by[id].candidate.values[k]));
    expect(row('a')).toEqual([1, 0.5, 0.6842, 1, 0.9, 0.9, 1, 1, 1]);
    expect(row('b')).toEqual([0.5, 0.3333, 0, 0.4, 0.8, 0.5, 0.5, 0.5, 0]);
    expect(row('c')).toEqual([0, 0, 0.4, 1, 0.95, 0.9, 1, 1, 1]);
    expect(row('d')).toEqual([1, 0, 0, 0.2, 0.8, 0.5, 1, 0.5, 0]);
  });

  test('the scores, and the order A, D, B, C: C has a higher score than B but does not offer the needed skill', () => {
    expect(['a', 'b', 'c', 'd'].map((id) => r4(by[id].score))).toEqual([0.8864, 0.446, 0.505, 0.574]);
    expect(ids(result)).toEqual(['a', 'd', 'b', 'c']);
    expect(result.list.map((e) => [e.place, e.group])).toEqual([[1, 1], [2, 1], [3, 1], [4, 2]]);
  });

  test('the mean score and the contributions of A, which add up to the difference from the mean', () => {
    expect(r4(weightedScore(FORMULA_WEIGHTS, result.means))).toBe(0.6029);
    expect(MATCH_FACTORS.map((k) => r4(by.a.contributions[k]))).toEqual([0.1125, 0.035, 0.0413, 0.021, 0.0052, 0.016, 0.0075, 0.025, 0.02]);
    expect(r4(Object.values(by.a.contributions).reduce((s, c) => s + c, 0))).toBe(0.2836);
  });
});

describe('contributions and effect words', () => {
  test('the four words, at their limits', () => {
    expect([0.12, 0.119, 0.02, 0.019, 0, -0.019, -0.02, -1].map((c) => effectWord(c, 2))).toEqual(['raises_a_lot', 'raises', 'raises', 'little', 'little', 'little', 'lowers', 'lowers']);
  });

  test('equal values give exactly 0, never a tiny rounding rest', () => {
    const same = Array.from({ length: 7 }, () => ({ ...candidate({}).values, reputation: 0.7363636363 }));
    const c = contributionsOf(FORMULA_WEIGHTS, same[0], factorMeans(same));
    expect(Object.values(c).every((x) => Object.is(x, 0))).toBe(true);
  });
});

// a random list of workers for the property tests (seeded)
function randomWorkers(rng, n) {
  const plumbing = SKILLS.filter((s) => s.category === 'plumbing_sanitary').map((s) => s.id);
  return Array.from({ length: n }, (_, i) => {
    const jobs = rng.next() < 0.4 ? null : { plumb_leak: rng.int(0, 5), plumb_pump: rng.int(1, 4) };
    return {
      _id: `w${String(i).padStart(3, '0')}`,
      skills: rng.shuffle(plumbing).slice(0, rng.int(1, 5)).map((id) => makeSkill(id, rng.pick(['none', 'weak', 'moderate', 'strong', 'disputed']))),
      experienceYears: rng.pick([null, 1, 4, 9, 20]), city: rng.pick(['Rawalpindi', 'Islamabad', 'Taxila']), availability: rng.pick(['Available', 'Available', 'Busy', 'Offline']),
      verificationStatus: rng.pick(['Verified', 'Unverified']), updatedAt: new Date(1.7e12 + rng.int(0, 5) * 1e9),
      reputation: jobs ? makeSnapshot({ expected: rng.next(), reliability: rng.next(), perSkill: jobs, reviewCount: rng.int(0, 5), ratingAverage: 4 }) : null,
    };
  });
}

describe('properties of the order', () => {
  const rng = createRng(77);
  const worlds = Array.from({ length: 25 }, () => randomWorkers(rng, rng.int(1, 30)));

  test('the contributions of every worker add up to score minus mean score', () => {
    for (const w of worlds) {
      const result = order(w.map((x) => candidate(x)));
      const mean = result.list.reduce((s, e) => s + e.score, 0) / result.list.length;
      for (const e of result.list) expect(Object.values(e.contributions).reduce((s, c) => s + c, 0)).toBeCloseTo(e.score - mean, 10);
    }
  });

  test('group 1 always stands before group 2, and inside a group the scores never rise', () => {
    for (const w of worlds) {
      const { list } = order(w.map((x) => candidate(x)), { newWorkerPlace: false });
      for (let i = 1; i < list.length; i += 1) {
        expect(list[i].group).toBeGreaterThanOrEqual(list[i - 1].group);
        if (list[i].group === list[i - 1].group) expect(list[i].score).toBeLessThanOrEqual(list[i - 1].score);
        expect(list[i].place).toBe(i + 1);
      }
    }
  });

  test('a better value of any one factor never lowers a place inside a group', () => {
    for (const w of worlds.slice(0, 10)) {
      const list = w.map((x) => candidate(x));
      const before = order(list, { newWorkerPlace: false });
      for (const factor of MATCH_FACTORS) {
        for (const target of list) {
          const better = list.map((c) => (c === target ? { ...c, values: { ...c.values, [factor]: Math.min(1, c.values[factor] + 0.3) } } : c));
          const after = order(better, { newWorkerPlace: false });
          expect(after.list.find((e) => e.candidate.id === target.id).place).toBeLessThanOrEqual(before.list.find((e) => e.candidate.id === target.id).place);
        }
      }
    }
  });

  test('price, name, bio, languages, profile completion, work history, stars and the budget change nothing', () => {
    for (const w of worlds.slice(0, 10)) {
      const changed = w.map((x, i) => ({
        ...x, hourlyRate: 100 * i, dailyRate: 5000 - i, bio: `bio ${i}`, languages: ['English'], profileCompletion: i, workHistory: [{ jobTitle: 'x' }], user: { name: `Z${i}` }, occupation: 'x',
        ...(x.reputation ? { reputation: { ...x.reputation, public: { ...x.reputation.public, ratingAverage: 1 + (i % 5) } } } : {}),
      }));
      const job = makeJob({ budget: { amount: 1, unit: 'day' }, description: 'other words', taskType: null });
      const a = order(w.map((x) => candidate(x)));
      const b = order(changed.map((x) => candidate(x, job)));
      expect(ids(b)).toEqual(ids(a));
      expect(b.list.map((e) => e.score)).toEqual(a.list.map((e) => e.score));
    }
  });

  test('the same input gives the same output, whatever the order of the input; ties: more jobs, newest profile, id', () => {
    for (const w of worlds) {
      const list = w.map((x) => candidate(x));
      expect(ids(order(rng.shuffle(list)))).toEqual(ids(order(list)));
    }
    const day = (d) => new Date(`2026-12-0${d}T00:00:00Z`);
    const tie = [{ _id: 'z', updatedAt: day(1) }, { _id: 'b', updatedAt: day(1) }, { _id: 'n', updatedAt: day(2) }].map((x) => candidate(x));
    expect(ids(order(tie))).toEqual(['n', 'b', 'z']);
    const flat = Object.fromEntries(MATCH_FACTORS.map((k) => [k, k === 'skill' ? 1 : 0]));
    const jobs = [candidate({ _id: 'few' }), candidate({ _id: 'more', updatedAt: day(1), reputation: makeSnapshot({ perSkill: { plumb_pump: 2 } }) })];
    expect(ids(orderCandidates(jobs, flat, { jobId: 'j' }))).toEqual(['more', 'few']);
  });

  test('an empty list is an empty list', () => {
    expect(order([])).toMatchObject({ list: [], placed: null });
  });
});

describe('two groups', () => {
  test('a job without skills has one group', () => {
    const list = [{ _id: 'x', skills: [makeSkill('plumb_pump')] }, { _id: 'y' }].map((w) => candidate(w, makeJob({ skills: [] })));
    expect(order(list).list.map((e) => e.group)).toEqual([1, 1]);
  });
});

describe('the new-worker place', () => {
  const strong = (i) => ({ _id: `s${i}`, experienceYears: 12, verificationStatus: 'Verified', reputation: makeSnapshot({ expected: 0.95 - i / 100, reliability: 0.9, perSkill: { plumb_leak: 5 }, reviewCount: 4, ratingAverage: 4.5 }) });
  const settled = (n) => Array.from({ length: n }, (_, i) => candidate(strong(i)));
  const fresh = (id, over = {}) => candidate({ _id: id, ...over });

  test('place 5 goes to a suitable new worker; the others move down by one; the score order is untouched otherwise', () => {
    expect(NEW_WORKER_PLACE).toBe(5);
    const result = order([...settled(7), fresh('n1')]);
    expect(ids(result)).toEqual(['s0', 's1', 's2', 's3', 'n1', 's4', 's5', 's6']);
    expect(result.placed).toBe('n1');
    expect(result.list.map((e) => e.newWorkerPlace)).toEqual([false, false, false, false, true, false, false, false]);
    expect(result.list.map((e) => e.place)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  test('nothing changes with five workers or fewer, with a new worker already in the first five, or when it is switched off', () => {
    expect(order([...settled(4), fresh('n1')]).placed).toBeNull();
    const already = order([...settled(4), fresh('n1'), fresh('n2'), fresh('n3')]);
    expect(already.placed).toBeNull();
    expect(order([...settled(7), fresh('n1')], { newWorkerPlace: false }).list[7].candidate.id).toBe('n1');
  });

  test('nobody suitable: every condition is needed', () => {
    const job = makeJob({ preferredDate: '2026-12-30', timeSlot: 'morning' });
    const not = [
      { skills: [makeSkill('plumb_leak')] }, // only a part of the work
      { availability: 'Busy' }, { availability: 'Offline' },
      { city: 'Islamabad' }, // nearby
      { skills: [makeSkill('plumb_leak', 'disputed'), makeSkill('plumb_geyser')] },
      { reputation: makeSnapshot({ perSkill: {}, acceptedTotal: 1 }) }, // had an accepted booking: not new
    ];
    for (const over of not) expect([over, order([...settled(6), fresh('n1', over)]).placed]).toEqual([over, null]);
    const booked = candidate({ _id: 'n1' }, job, { dayBookings: [{ timeSlot: 'morning' }] });
    expect(order([...settled(6), booked]).placed).toBeNull();
    expect(order([...settled(6), candidate({ _id: 'n1' }, job, { dayBookings: [{ timeSlot: 'evening' }] })]).placed).toBe('n1');
  });

  // A rule changed AFTER the test run (the simulated workers have no disputed proof)
  describe('proof in question for any skill of the trade: never place 5', () => {
    const both = [makeSkill('plumb_leak'), makeSkill('plumb_geyser')];
    const placed = (skills, job) => order([...settled(6), candidate({ _id: 'n1', skills }, job)]).placed;

    test.each([
      ['a needed skill', [makeSkill('plumb_leak', 'disputed'), makeSkill('plumb_geyser')], makeJob()],
      ['a skill of the trade that the job does not name', [...both, makeSkill('plumb_pump', 'disputed')], makeJob()],
      ['the job names no skill', [...both, makeSkill('plumb_pump', 'disputed')], makeJob({ skills: [] })],
      ['a skill written by the worker (custom) in the trade', [...both, makeSkill('custom_pipes', 'disputed')], makeJob()],
    ])('%s', (_, skills, job) => {
      expect(placed(both, job)).toBe('n1'); // the same worker without the disputed proof gets the place
      expect(placed(skills, job)).toBeNull();
    });

    test('a disputed proof in another trade does not matter for this job', () => {
      const other = [...both, makeSkill('ac_service', 'disputed', 'ac_appliance_repair')];
      expect(placed(other, makeJob())).toBe('n1');
      expect(placed(other, makeJob({ skills: [] }))).toBe('n1');
    });

    test('another suitable new worker gets the place instead, for every job', () => {
      const list = [...settled(6), fresh('n1', { skills: [...both, makeSkill('plumb_pump', 'disputed')] }), fresh('n2')];
      for (let j = 0; j < 50; j += 1) expect(order(list, { jobId: `job-${j}` }).placed).toBe('n2');
    });
  });

  test('which one: the documented hash of the job id, so one job always shows the same worker', () => {
    const news = ['n3', 'n1', 'n2'];
    for (const jobId of ['64a000000000000000000001', '64a000000000000000000002', 'job-x']) {
      const list = [...settled(6), ...news.map((id) => fresh(id))];
      const expected = ['n1', 'n2', 'n3'][Number.parseInt(createHash('sha256').update(jobId).digest('hex').slice(0, 8), 16) % 3];
      expect(order(list, { jobId }).placed).toBe(expected);
      expect(order(list, { jobId }).placed).toBe(expected);
    }
  });

  test('over many jobs every suitable new worker is chosen, about equally often', () => {
    const list = [...settled(6), ...['n1', 'n2', 'n3', 'n4'].map((id) => fresh(id))];
    const count = {};
    for (let j = 0; j < 2000; j += 1) count[order(list, { jobId: `job-${j}` }).placed] = (count[order(list, { jobId: `job-${j}` }).placed] ?? 0) + 1;
    expect(Object.keys(count).sort()).toEqual(['n1', 'n2', 'n3', 'n4']);
    for (const n of Object.values(count)) expect(Math.abs(n - 500)).toBeLessThan(80);
  });
});

describe('the reasons', () => {
  const reasonsOf = (workers, id, { job = makeJob(), baseRate = 0.8, extra = {} } = {}) => {
    const list = workers.map((w) => candidate(w, job, extra[w._id] ?? {}));
    const result = order(list);
    return explain(result.list.find((e) => e.candidate.id === id), { baseRate, weightSum: result.weightSum });
  };
  const codes = (r) => r.reasons.map((x) => x.code);
  const plain = { _id: 'plain', city: 'Islamabad', availability: 'Offline' };

  test('worked example: A: the skills, the city, then the three facts that lift A most', () => {
    const r = reasonsOf(Object.values(EXAMPLE), 'a');
    // by contribution: history 0.0413, evidence 0.0350, availability 0.0250
    expect(codes(r)).toEqual(['skill_all', 'same_city', 'history_skill', 'evidence', 'available']);
    expect(r.reasons[0].params.skills.map((s) => s.skillId)).toEqual(['plumb_leak', 'plumb_geyser']);
    expect(r.reasons[1].params).toEqual({ city: 'Rawalpindi' });
    expect(r.reasons[2].params).toEqual({ count: 6 });
    expect(r.reasons[3].params.skills.map((s) => s.skillId)).toEqual(['plumb_leak']);
    expect(r.goodToKnow).toEqual([]);
  });

  test('B: a part of the work, a nearby city; no reason from a factor below the mean', () => {
    const r = reasonsOf(Object.values(EXAMPLE), 'b');
    expect(codes(r).slice(0, 2)).toEqual(['skill_some', 'nearby_city']);
    expect(r.reasons[1].params).toEqual({ city: 'Islamabad' });
    expect(codes(r)).toContain('evidence'); // 1/3 is above the mean of the list
    expect(codes(r)).not.toContain('available');
    expect(r.goodToKnow.map((g) => g.code)).toEqual(['busy', 'missing_skills']);
    expect(r.goodToKnow[1].params.skills.map((s) => s.skillId)).toEqual(['plumb_geyser']);
  });

  test('a worker of the second group, and a job without skills: "works in this trade"', () => {
    expect(codes(reasonsOf(Object.values(EXAMPLE), 'c'))[0]).toBe('trade_only');
    expect(codes(reasonsOf([{ _id: 'x' }], 'x', { job: makeJob({ skills: [] }) }))[0]).toBe('trade_only');
  });

  test('at most three reasons after the skill and the city line, the largest contribution first', () => {
    const full = { ...EXAMPLE.A, reputation: makeSnapshot({ expected: 0.95, reliability: 0.95, perSkill: { plumb_leak: 9 }, reviewCount: 8, ratingAverage: 4.9 }) };
    const list = [candidate(full), candidate(plain)];
    const result = order(list);
    const entry = result.list.find((e) => e.candidate.id === 'a');
    const r = explain(entry, { baseRate: 0.8, weightSum: 1 });
    expect(r.reasons).toHaveLength(5);
    const factorOf = { evidence: 'evidence', history_skill: 'history', history_any: 'history', experience: 'experience', reputation: 'reputation', reliability: 'reliability', available: 'availability', identity: 'identity' };
    const shown = r.reasons.slice(2).map((x) => entry.contributions[factorOf[x.code]]);
    expect(shown).toEqual([...shown].sort((a, b) => b - a));
    const hidden = Object.values(factorOf).filter((f) => !r.reasons.slice(2).some((x) => factorOf[x.code] === f)).map((f) => entry.contributions[f]);
    expect(Math.max(...hidden)).toBeLessThanOrEqual(Math.min(...shown));
  });

  test.each([
    // [reason, what makes it true, what makes it untrue]
    ['evidence', { skills: [makeSkill('plumb_leak', 'weak'), makeSkill('plumb_geyser')] }, { skills: [makeSkill('plumb_leak', 'disputed'), makeSkill('plumb_geyser', 'pending')] }],
    ['history_skill', { reputation: makeSnapshot({ perSkill: { plumb_leak: 1 } }) }, { reputation: makeSnapshot({ perSkill: {} }) }],
    ['history_any', { reputation: makeSnapshot({ perSkill: { plumb_pump: 1 } }) }, { reputation: makeSnapshot({ perSkill: { plumb_leak: 1 } }) }],
    ['experience', { experienceYears: 2 }, { experienceYears: 1 }],
    ['reputation', { reputation: makeSnapshot({ reviewCount: 1, ratingAverage: 4, expected: 0.8 }) }, { reputation: makeSnapshot({ reviewCount: 1, ratingAverage: 3.9, expected: 0.8 }) }],
    ['reputation', { reputation: makeSnapshot({ reviewCount: 1, ratingAverage: 5, expected: 0.8 }) }, { reputation: makeSnapshot({ reviewCount: 9, ratingAverage: 5, expected: 0.79 }) }],
    ['reputation', { reputation: makeSnapshot({ reviewCount: 1, ratingAverage: 5, expected: 0.8 }) }, {}], // no review at all
    ['available', {}, { availability: 'Busy' }],
    ['identity', { verificationStatus: 'Verified' }, { verificationStatus: 'Pending' }],
  ])('%s only when the fact is true (contribution 0: alone in the list)', (code, yes, no) => {
    // alone in the list every contribution is 0, so only the facts decide; the factors that come first are switched off
    const alone = (over) => {
      const c = candidate({ availability: 'Offline', _id: 'x', ...over });
      const entry = order([c]).list[0];
      const all = explain(entry, { baseRate: 0.8, weightSum: 1, maxReasons: 9 });
      return all.reasons.map((x) => x.code);
    };
    expect(alone(code === 'available' ? { availability: 'Available' } : yes)).toContain(code);
    expect(alone(no)).not.toContain(code);
  });

  test('reliability: at least 3 accepted, 80% finished, no no-show; the counts are the public ones', () => {
    const rel = (o) => {
      const entry = order([candidate({ _id: 'x', reputation: makeSnapshot(o) })]).list[0];
      return explain(entry, { baseRate: 0.8, weightSum: 1, maxReasons: 9 }).reasons.find((x) => x.code === 'reliability') ?? null;
    };
    expect(rel({ perSkill: { plumb_leak: 4 }, early: 1 })).toEqual({ code: 'reliability', params: { done: 4, accepted: 5 } });
    expect(rel({ perSkill: { plumb_leak: 2 } })).toBeNull(); // only 2
    expect(rel({ perSkill: { plumb_leak: 3 }, late: 1 })).toBeNull(); // 75%
    expect(rel({ perSkill: { plumb_leak: 9 }, noShows: 1 })).toBeNull();
    // a job the customer cancelled after acceptance is not the worker's: it is not in the sentence
    expect(rel({ perSkill: { plumb_leak: 4 }, acceptedTotal: 7 })).toEqual({ code: 'reliability', params: { done: 4, accepted: 4 } });
  });

  test('available: not said when the worker has a booking at that time; then "may be busy on that day", nothing about a booking', () => {
    const job = makeJob({ preferredDate: '2026-12-30', timeSlot: 'morning' });
    const r = reasonsOf([{ _id: 'x' }], 'x', { job, extra: { x: { dayBookings: [{ timeSlot: 'morning' }] } } });
    expect(codes(r)).not.toContain('available');
    expect(r.goodToKnow).toEqual([{ code: 'day_maybe_busy', params: {} }]);
    expect(JSON.stringify(r)).not.toMatch(/booking/i);
  });

  test('good to know: at most two, in the fixed order of priority', () => {
    const job = makeJob({ preferredDate: '2026-12-30' });
    const all = { _id: 'x', availability: 'Busy', skills: [makeSkill('plumb_leak', 'disputed')] };
    expect(reasonsOf([all], 'x', { job, extra: { x: { dayBookings: [{ timeSlot: 'any' }] } } }).goodToKnow.map((g) => g.code)).toEqual(['disputed_proof', 'day_maybe_busy']);
    expect(reasonsOf([{ ...all, availability: 'Offline' }], 'x').goodToKnow.map((g) => g.code)).toEqual(['offline', 'disputed_proof']);
    expect(reasonsOf([{ _id: 'x', availability: 'Busy', skills: [makeSkill('plumb_leak')] }], 'x').goodToKnow.map((g) => g.code)).toEqual(['busy', 'missing_skills']);
  });

  // Review of A job that names no skill hid the disputed proof of the worker
  test('disputed proof is told by the name of the skill, also for a job that names no skill', () => {
    const worker = { _id: 'x', skills: [makeSkill('plumb_leak', 'disputed'), makeSkill('ac_service', 'disputed', 'ac_appliance_repair')] };
    const told = { code: 'disputed_proof', params: { skills: [{ skillId: 'plumb_leak', name: 'plumb_leak' }] } };
    for (const job of [makeJob({ skills: [] }), makeJob({ skills: [{ skillId: 'plumb_leak', name: 'Water leak repair' }] })]) {
      const r = reasonsOf([worker], 'x', { job });
      expect(r.goodToKnow).toEqual([told]); // only skills of the job's trade
      expect(r.factors.find((f) => f.key === 'evidence').fact).toEqual(told);
    }
  });

  test('a factor with a contribution below zero is never a reason', () => {
    const r = reasonsOf([{ _id: 'x', experienceYears: 3 }, { _id: 'y', experienceYears: 12 }], 'x');
    expect(codes(r)).not.toContain('experience');
    expect(r.factors.find((f) => f.key === 'experience')).toMatchObject({ effect: 'lowers', fact: { code: 'experience', params: { years: 3 } } });
  });

  test('all points: nine factors in order, an effect word and a public fact each; no number of the engine', () => {
    const r = reasonsOf(Object.values(EXAMPLE), 'a');
    expect(r.factors.map((f) => f.key)).toEqual([...MATCH_FACTORS]);
    expect(r.factors.map((f) => f.effect)).toEqual(['raises_a_lot', 'raises', 'raises', 'raises', 'little', 'raises', 'little', 'raises', 'raises']);
    expect(r.factors.map((f) => f.fact.code)).toEqual(['skill_all', 'evidence', 'history_skill', 'experience', 'reputation', 'reliability', 'same_city', 'available', 'identity']);
    const d = reasonsOf(Object.values(EXAMPLE), 'd');
    expect(d.factors.map((f) => f.fact.code)).toEqual(['skill_all', 'evidence_none', 'history_none', 'experience', 'reviews_none', 'reliability_none', 'same_city', 'busy', 'identity_none']);
    const c = reasonsOf(Object.values(EXAMPLE), 'c');
    expect(c.factors[0].fact).toEqual({ code: 'missing_skills', params: { skills: [{ skillId: 'plumb_leak', name: 'Water leak repair' }, { skillId: 'plumb_geyser', name: 'Geyser installation' }] } });
  });

  test('reviews that are not (yet) good are told as a count only', () => {
    const r = reasonsOf([{ _id: 'x', reputation: makeSnapshot({ perSkill: { plumb_leak: 1 }, reviewCount: 2, ratingAverage: 3, expected: 0.6 }) }], 'x');
    expect(r.factors.find((f) => f.key === 'reputation').fact).toEqual({ code: 'reviews', params: { count: 2 } });
  });
});

describe('nearby cities (provisional table)', () => {
  test('twelve pairs; every name is in the city table; symmetric; never the city itself', () => {
    expect(NEARBY_CITY_PAIRS).toHaveLength(12);
    const known = new Set(CITY_REGIONS.map((c) => c.city));
    for (const [a, b] of NEARBY_CITY_PAIRS) {
      expect([a, known.has(a), b, known.has(b)]).toEqual([a, true, b, true]);
      expect(a).not.toBe(b);
      expect(areNearby(a, b) && areNearby(b, a)).toBe(true);
      expect(nearbyCitiesOf(a)).toContain(b);
      expect(nearbyCitiesOf(b)).toContain(a);
    }
    expect(new Set(NEARBY_CITY_PAIRS.map((p) => [...p].sort().join('|'))).size).toBe(12);
  });
  test('spellings, unknown cities and pairs that are not in the table', () => {
    expect(nearbyCitiesOf('pindi')).toEqual(['Islamabad', 'Taxila', 'Wah Cantt']);
    expect(areNearby('راولپنڈی', 'islamabad')).toBe(true);
    expect(nearbyCitiesOf('Chak 45')).toEqual([]);
    expect(areNearby('Rawalpindi', 'Haripur')).toBe(false);
    expect(areNearby('Rawalpindi', 'pindi')).toBe(false); // the same city is not "nearby"
    expect(nearbyCitiesOf('Murree')).toEqual([]); // a mountain route
  });
});
