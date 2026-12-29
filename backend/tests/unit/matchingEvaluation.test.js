// Module 7: the simulation around the matching engine (evaluation/matching). Every number here is a check of the tools,
// not a result. No test in this file uses the protocol's test seeds.
import { describe, test, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DEV_SEEDS, MARKET, RULES, SIM, TEST_SEEDS, TRAINING, WORLDS } from '../../evaluation/matching/config.js';
import { simulateWorld, trueChance } from '../../evaluation/matching/simulate.js';
import { buildMethods } from '../../evaluation/matching/methods.js';
import { gini, listMetrics } from '../../evaluation/matching/metrics.js';
import { runMarket } from '../../evaluation/matching/market.js';
import { evaluateSeed, summarizeWorld, testRefusal } from '../../evaluation/matching/evaluate.js';
import { modelIdOf, pastJobs, trainLogistic } from '../../evaluation/matching/train.js';
import { createRng } from '../../evaluation/reputation/rng.js';
import { decide } from '../../evaluation/matching/decide.js';
import { ndcgAtK } from '../../evaluation/reputation/metrics.js';
import { FORMULA_WEIGHTS, MATCH_FACTORS } from '../../config/matching.js';
import { skillById } from '../../config/skillTaxonomy.js';

const SEED = 777001; // not a protocol seed
const share = (list, f) => list.filter(f).length / list.length;
const TRAINED = { skill: 1, evidence: 0.15, history: 0.15, experience: 0.4, reputation: 1.2, reliability: 0.3, location: 0.4, availability: 2, identity: 0.15 };

describe('the protocol numbers', () => {
  test('seeds: development, training and test never overlap', () => {
    expect([DEV_SEEDS.first, DEV_SEEDS.count, TEST_SEEDS.first, TEST_SEEDS.count, TRAINING.firstSeed]).toEqual([20261226, 30, 20290101, 30, 20280101]);
    const lastTraining = TRAINING.firstSeed + Math.ceil(TRAINING.jobs / SIM.jobs) - 1;
    expect(DEV_SEEDS.first + DEV_SEEDS.count - 1).toBeLessThan(TRAINING.firstSeed);
    expect(lastTraining).toBeLessThan(TEST_SEEDS.first);
  });
  test('ten worlds; base changes nothing', () => {
    expect(Object.keys(WORLDS)).toEqual(['base', 'false_claims', 'young_platform', 'old_platform', 'lenient_stars', 'fake_reviews', 'little_proof', 'years_say_nothing', 'noisy_stars', 'far_workers']);
    expect(WORLDS.base.changes).toEqual({});
  });
  test('no Math.random and no clock in the simulated world', () => {
    const dir = resolve(import.meta.dirname, '../../evaluation/matching');
    for (const f of ['simulate.js', 'market.js', 'methods.js', 'metrics.js', 'config.js']) {
      expect(readFileSync(join(dir, f), 'utf8')).not.toMatch(/Math\.random\(|Date\.now\(|new Date\(\)/);
    }
    expect(readdirSync(dir)).toContain('evaluate.js');
  });
});

describe('the simulated world', () => {
  const world = simulateWorld({ seed: SEED });

  test('the same seed gives the same world, another seed another one', () => {
    expect(JSON.stringify(simulateWorld({ seed: SEED }))).toBe(JSON.stringify(world));
    expect(JSON.stringify(simulateWorld({ seed: SEED + 1 }))).not.toBe(JSON.stringify(world));
  });

  test('150 workers, 60 jobs, seven plumbing skills; ids are unique', () => {
    expect([world.workers.length, world.jobs.length]).toEqual([150, 60]);
    expect(SIM.skills).toHaveLength(7);
    for (const id of SIM.skills) expect(skillById(id).category).toBe('plumbing_sanitary');
    expect(new Set(world.workers.map((w) => w.profile._id)).size).toBe(150);
  });

  test('about the shares of the protocol (over many workers)', () => {
    const many = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((i) => simulateWorld({ seed: SEED + i }).workers);
    const near = (x, y, by = 0.04) => expect(Math.abs(x - y)).toBeLessThan(by);
    near(share(many, (w) => w.profile.reputation === null), 0.4);
    near(share(many, (w) => w.profile.city !== 'Rawalpindi'), 0.3);
    near(share(many, (w) => w.profile.availability === 'Available'), 0.7);
    near(share(many, (w) => w.profile.availability === 'Offline'), 0.1);
    near(share(many, (w) => w.profile.experienceYears === null), 0.05);
    near(share(many, (w) => w.profile.verificationStatus === 'Verified'), 0.3 + 0.4 * 0.8);
    near(many.reduce((s, w) => s + w.hidden.rel, 0) / many.length, 0.8);
    near(many.reduce((s, w) => s + w.hidden.trueSkills.length, 0) / many.length, 3, 0.15);
    const claims = many.flatMap((w) => w.profile.skills.map((s) => ({ real: w.hidden.trueSkills.includes(s.skillId), proven: s.evidenceSummary.status === 'verified' })));
    near(share(claims.filter((c) => c.real), (c) => c.proven), 0.3);
    near(share(claims.filter((c) => !c.real), (c) => c.proven), 0.03);
    const jobs = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((i) => simulateWorld({ seed: SEED + i }).jobs);
    [0.125, 0.5, 0.25, 0.125].forEach((p, n) => near(share(jobs, (j) => j.job.skills.length === n), p, 0.07));
  });

  // Rests on this: the rule of place 5 changed after the test run, and no simulated worker can feel the change
  test('no simulated worker has a disputed proof, in any world', () => {
    for (const [name, { changes }] of Object.entries(WORLDS)) {
      const statuses = new Set(simulateWorld({ seed: SEED, world: changes }).workers.flatMap((w) => w.profile.skills.map((x) => x.evidenceSummary.status)));
      expect([name, [...statuses].sort()]).toEqual([name, ['self_declared', 'verified']]);
    }
  });

  test('the reputation numbers come from the production engine', () => {
    const w = world.workers.find((x) => x.profile.reputation?.public.reviewCount > 0);
    expect(w.profile.reputation).toMatchObject({ engineVersion: 'rep-2', baseRate: world.baseRate });
    expect(world.baseRate).toBeGreaterThan(0.5);
  });

  test('the true chance of a good job, by hand', () => {
    const hidden = { quality: 0.8, rel: 0.9, trueSkills: ['plumb_leak'], falseSkills: ['plumb_pump'] };
    const person = (over) => ({ hidden, profile: { availability: 'Available', city: 'Rawalpindi', ...over } });
    expect(trueChance(person(), ['plumb_leak'], false)).toBeCloseTo(0.8 * 0.9 * 0.95, 12);
    expect(trueChance(person(), [], false)).toBeCloseTo(0.8 * 0.9 * 0.95, 12);
    expect(trueChance(person(), ['plumb_leak', 'plumb_pump', 'plumb_drain'], false)).toBeCloseTo(((0.8 + 0.28 + 0.28) / 3) * 0.9 * 0.95, 12);
    expect(trueChance(person({ availability: 'Busy' }), ['plumb_leak'], true)).toBeCloseTo(0.8 * 0.9 * 0.5 * 0.3, 12);
    expect(trueChance(person({ availability: 'Offline', city: 'Islamabad' }), ['plumb_leak'], false)).toBeCloseTo(0.8 * 0.9 * 0.15 * 0.9, 12);
    expect(trueChance(person({ city: 'Islamabad' }), ['plumb_leak'], false, WORLDS.far_workers.changes)).toBeCloseTo(0.8 * 0.9 * 0.95 * 0.6, 12);
  });

  test('a world changes only what it says: the people stay the same people', () => {
    const same = (name, get) => expect(simulateWorld({ seed: SEED, world: WORLDS[name].changes }).workers.map(get)).toEqual(world.workers.map(get));
    const quality = (w) => [w.hidden.quality, w.hidden.rel, w.hidden.trueSkills];
    for (const name of ['false_claims', 'young_platform', 'old_platform', 'lenient_stars', 'fake_reviews', 'little_proof', 'noisy_stars', 'far_workers']) same(name, quality);
    same('years_say_nothing', (w) => [w.hidden.years, w.hidden.rel]);
    same('little_proof', (w) => w.profile.reputation);
    same('far_workers', (w) => w.profile.skills);
    const fake = simulateWorld({ seed: SEED, world: WORLDS.fake_reviews.changes });
    const extra = fake.workers.map((w, i) => (w.profile.reputation?.public.reviewCount ?? 0) - (world.workers[i].profile.reputation?.public.reviewCount ?? 0));
    expect([...new Set(extra)].sort()).toEqual([0, 5]);
    fake.workers.forEach((w, i) => { if (extra[i]) expect(w.hidden.quality).toBeLessThan(0.65); });
  });
});

describe('the measures', () => {
  test('Gini by hand: equal 0; one has everything (n - 1) / n; 1, 2, 3, 4 gives 0.25', () => {
    expect(gini([3, 3, 3])).toBe(0);
    expect(gini([0, 0, 0, 5])).toBeCloseTo(0.75, 12);
    expect(gini([4, 1, 3, 2])).toBeCloseTo(0.25, 12);
    expect(gini([0, 0])).toBe(0);
  });

  test('one list: NDCG as in the Module 4 metrics, the mean chance and the new workers of the first five', () => {
    const gains = [0.9, 0.1, 0.5, 0.7, 0.2, 0.8, 0.3];
    const order = [2, 0, 1, 5, 3, 4, 6];
    const isNew = [false, true, false, false, true, true, false];
    const m = listMetrics(order.map((i) => ({ gain: gains[i], isNew: isNew[i] })), gains);
    expect(m.ndcg5).toBeCloseTo(ndcgAtK(order, gains, 5), 12);
    expect(m.ndcg10).toBeCloseTo(ndcgAtK(order, gains, 10), 12);
    // by hand: DCG@5 = 0.5 + 0.9/log2(3) + 0.1/2 + 0.8/log2(5) + 0.7/log2(6); ideal 0.9 + 0.8/log2(3) + 0.7/2 + 0.5/log2(5) + 0.3/log2(6)
    expect(m.ndcg5).toBeCloseTo((0.5 + 0.9 / Math.log2(3) + 0.05 + 0.8 / Math.log2(5) + 0.7 / Math.log2(6)) / (0.9 + 0.8 / Math.log2(3) + 0.35 + 0.5 / Math.log2(5) + 0.3 / Math.log2(6)), 12);
    expect(m.chance5).toBeCloseTo((0.5 + 0.9 + 0.1 + 0.8 + 0.7) / 5, 12);
    expect(m.new5).toBeCloseTo(2 / 5, 12);
  });
});

describe('the methods', () => {
  const methods = buildMethods({ formula: FORMULA_WEIGHTS, trained: TRAINED });

  test('the four orders of today, three new methods, their places and the ablations', () => {
    const names = Object.keys(methods);
    expect(names.slice(0, 4)).toEqual(['updated', 'stars', 'track_record', 'skills_then_track']);
    for (const m of ['equal', 'formula', 'trained']) expect(names).toEqual(expect.arrayContaining([m, `${m}+place`]));
    expect(names).toEqual(expect.arrayContaining(['formula+best_new', 'trained+best_new']));
    for (const m of ['formula', 'trained']) for (const k of MATCH_FACTORS) expect(names).toEqual(expect.arrayContaining([`${m}-${k}`, `${m}-${k}+place`]));
    expect(names).toHaveLength(4 + 3 * 2 + 2 + 2 * 9 * 2);
    expect(Object.keys(buildMethods({ formula: FORMULA_WEIGHTS, trained: null })).some((n) => n.startsWith('trained'))).toBe(false);
  });

  test('one seed: every method gives numbers between 0 and 1, twice the same; the formula beats a random order', () => {
    const a = evaluateSeed({ seed: SEED, methods, jobs: 20 });
    expect(evaluateSeed({ seed: SEED, methods, jobs: 20 })).toEqual(a);
    for (const m of Object.values(a)) for (const x of Object.values(m)) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(1); }
    expect(a.formula.ndcg5).toBeGreaterThan(a.updated.ndcg5);
    expect(a['formula+place'].new5).toBeGreaterThanOrEqual(a.formula.new5);
  });

  test('the summary has the paired comparison against another method, seed by seed', () => {
    const s = summarizeWorld([{ a: { ndcg5: 0.5 }, b: { ndcg5: 0.4 } }, { a: { ndcg5: 0.6 }, b: { ndcg5: 0.6 } }]);
    expect(s.a.ndcg5).toMatchObject({ n: 2, perSeed: [0.5, 0.6] });
    expect(s.a.ndcg5.mean).toBeCloseTo(0.55, 12);
  });
});

describe('the long-run market', () => {
  const small = { ...MARKET, workers: 20, jobs: 80, joinEvery: 10, firstJobWithin: 40 };
  test('the same seed gives the same market; the measures have sensible ranges', () => {
    const a = runMarket({ seed: SEED, weights: FORMULA_WEIGHTS, place: true, market: small });
    expect(runMarket({ seed: SEED, weights: FORMULA_WEIGHTS, place: true, market: small })).toEqual(a);
    expect(Object.keys(a).sort()).toEqual(['firstJobShare', 'giniExposure', 'meanChance', 'neverShownShare']);
    for (const x of Object.values(a)) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(1); }
  });
  test('today’s orders run too', () => {
    expect(runMarket({ seed: SEED, order: 'track_record', market: small }).meanChance).toBeGreaterThan(0);
    expect(runMarket({ seed: SEED, order: 'updated', market: small }).meanChance).toBeGreaterThan(0);
  });
});

// ---- the rules on made-up results ----
const seeds = (value, wins = 30, by = 0.02) => Array.from({ length: 30 }, (_, i) => (i < wins ? value : value - 2 * by));
function madeUp({ formula = 0.76, trained = 0.82, worlds = {}, today = 0.5, placeCost = 0.01, firstJob = [0.3, 0.6], chance = [0.55, 0.55] } = {}) {
  const m = (perSeed) => ({ ndcg5: { perSeed, mean: perSeed.reduce((a, b) => a + b, 0) / perSeed.length } });
  const world = (f, t) => ({ methods: { formula: m(seeds(f)), trained: m(Array.isArray(t) ? t : seeds(t)), 'formula+place': m(seeds(f - placeCost)), 'trained+place': m(seeds((Array.isArray(t) ? 0.8 : t) - placeCost)), ...Object.fromEntries(['updated', 'stars', 'track_record', 'skills_then_track'].map((k) => [k, m(seeds(today))])) } });
  const market = (i) => ({ firstJobShare: { perSeed: seeds(firstJob[i]) }, meanChance: { perSeed: seeds(chance[i]), mean: chance[i] } });
  return {
    worlds: Object.fromEntries(Object.keys(WORLDS).map((name) => [name, world(...(worlds[name] ?? [formula, trained]))])),
    market: { methods: { formula: market(0), 'formula+place': market(1), trained: market(0), 'trained+place': market(1) } },
  };
}

describe('the rules fixed in advance', () => {
  test('the limits of the protocol', () => {
    expect(RULES).toEqual({ MIN_GAIN: 0.01, MIN_WINS: 24, MAX_LOSS_ELSEWHERE: 0.01, H2_MAX_CHANCE_LOSS: 0.02, H3_MAX_NDCG_LOSS: 0.02 });
  });
  test('trained goes live when it is better in base and never clearly worse elsewhere', () => {
    const d = decide(madeUp());
    expect(d).toMatchObject({ live: 'trained', H1: { met: true }, H2: { met: true }, H3: { met: true } });
    expect(d.trainedRule).toMatchObject({ gainInBase: { met: true, wins: 30 }, elsewhere: { met: true } });
  });
  test('formula stays live: gain too small, too few seeds, or one bad world', () => {
    expect(decide(madeUp({ trained: 0.765 })).live).toBe('formula');
    const manyLost = seeds(0.9, 23, 0.1); // mean far above, but only 23 of 30 seeds higher
    expect(decide(madeUp({ worlds: { base: [0.76, manyLost] } })).trainedRule.gainInBase).toMatchObject({ met: false, wins: 23 });
    expect(decide(madeUp({ worlds: { base: [0.76, seeds(0.9, 24, 0.1)] } })).live).toBe('trained');
    const bad = decide(madeUp({ worlds: { noisy_stars: [0.76, 0.74] } }));
    expect(bad.live).toBe('formula');
    expect(bad.trainedRule.elsewhere).toMatchObject({ met: false, worst: { world: 'noisy_stars' } });
  });
  test('H1, H2 and H3 can fail, each on its own', () => {
    expect(decide(madeUp({ today: 0.9 })).H1.met).toBe(false);
    expect(decide(madeUp({ firstJob: [0.6, 0.6] })).H2.met).toBe(false); // equal is not higher
    expect(decide(madeUp({ chance: [0.55, 0.52] })).H2.met).toBe(false);
    expect(decide(madeUp({ placeCost: 0.03 })).H3.met).toBe(false);
    expect(decide(madeUp({ placeCost: 0.03 })).H1.met).toBe(true);
  });
  test('the hypotheses are about the live method', () => {
    expect(decide(madeUp({ trained: 0.7 })).H3.method).toBe('formula');
    expect(decide(madeUp()).H3.method).toBe('trained');
  });
});

describe('the test run happens once', () => {
  const ok = { frozen: { modelId: 'abc' }, modelId: 'abc', commit: '1234567', existing: [] };
  test('refused without the freeze, with another model, with uncommitted changes, and a second time', () => {
    expect(testRefusal(ok)).toBeNull();
    expect(testRefusal({ ...ok, frozen: null })).toMatch(/frozen/);
    expect(testRefusal({ ...ok, modelId: 'other' })).toMatch(/model/);
    expect(testRefusal({ ...ok, commit: '1234567+uncommitted-changes' })).toMatch(/commit/);
    expect(testRefusal({ ...ok, commit: null })).toMatch(/commit/);
    expect(testRefusal({ ...ok, existing: ['SIMULATION-match-test-2026-12-26-1234abcd.json'] })).toMatch(/once/i);
  });
});

describe('training: logistic regression with a floor under every weight', () => {
  const cfg = { ...TRAINING, steps: 400 };
  // a tiny set: only skill and availability matter, identity works against a good job
  const rows = (() => {
    const rng = createRng(5);
    return Array.from({ length: 1500 }, () => {
      const x = MATCH_FACTORS.map(() => rng.next());
      const z = -2 + 3 * x[0] + 2 * x[7] - 2 * x[8];
      return { x, y: rng.next() < 1 / (1 + Math.exp(-z)) ? 1 : 0 };
    });
  })();
  test('it finds what matters, and no weight falls below the floor', () => {
    const { weights, intercept } = trainLogistic(rows, cfg);
    const w = Object.fromEntries(MATCH_FACTORS.map((k, i) => [k, weights[i]]));
    expect(w.skill).toBeGreaterThan(1.5);
    expect(w.availability).toBeGreaterThan(1);
    expect(w.identity).toBe(0.15); // it would be negative without the floor
    expect(Math.min(...weights)).toBeGreaterThanOrEqual(0.15);
    expect(intercept).toBeLessThan(0);
  });
  test('the first step by hand: from zero, the gradient is the mean of (0.5 - y) x', () => {
    const two = [{ x: [1, 0, 0, 0, 0, 0, 0, 0, 0], y: 1 }, { x: [0, 1, 0, 0, 0, 0, 0, 0, 0], y: 0 }];
    const { weights, intercept } = trainLogistic(two, { ...TRAINING, steps: 1 });
    expect(weights[0]).toBeCloseTo(2 * 0.25, 12); // 0 - 2 x (0.5 x (0.5 - 1))
    expect(weights.slice(1)).toEqual(Array(8).fill(0.15)); // the second one went to -0.5 and is lifted to the floor
    expect(intercept).toBeCloseTo(0, 12);
  });
  test('the model id is the hash of the weights only', () => {
    const w = Object.fromEntries(MATCH_FACTORS.map((k, i) => [k, i / 10]));
    expect(modelIdOf(w)).toMatch(/^[0-9a-f]{12}$/);
    expect(modelIdOf({ ...w })).toBe(modelIdOf(w));
    expect(modelIdOf({ ...w, skill: 0.000001 })).not.toBe(modelIdOf(w));
  });
  test('the past jobs: from the training seeds, a random worker who offers a needed skill', () => {
    const past = pastJobs({ ...TRAINING, jobs: 120 });
    expect(past).toHaveLength(120);
    expect(new Set(past.map((r) => r.seed))).toEqual(new Set([20280101, 20280102]));
    for (const r of past) { expect(r.x[0]).toBeGreaterThan(0); expect([0, 1]).toContain(r.y); }
    expect(pastJobs({ ...TRAINING, jobs: 120 })).toEqual(past);
  });
});
