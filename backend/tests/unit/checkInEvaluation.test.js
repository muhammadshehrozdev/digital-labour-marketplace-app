// Module 10: the check-in simulation (evaluation/check-in). Every number here is a check of the tools, not a result.
// No test in this file uses the protocol's test seeds.
import { describe, test, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ARRIVALS, CANDIDATES, DEV_SEEDS, DISTANCES, GROUPS, GUESSERS, PHONES, RULES, TEST_SEEDS, WORLDS, WRONG_PLACES, idOf, seedList } from '../../evaluation/check-in/config.js';
import { arrival, guessers, phoneReading } from '../../evaluation/check-in/simulate.js';
import { choose, decide } from '../../evaluation/check-in/decide.js';
import { ANSWERS, DEV_FILE, RESULTS_DIR, answersFor, combine, evaluateSeed, fingerprint, quantile, testRefusal } from '../../evaluation/check-in/evaluate.js';
import { PLACE_RULE } from '../../config/placeRule.js';
import { createRng } from '../../evaluation/reputation/rng.js';
import { distanceMeters, placeResult } from '../../services/visits/place.js';

const SEED = 777100; // not a protocol seed
const DIR = resolve(import.meta.dirname, '../../evaluation/check-in');
const many = (n, make) => Array.from({ length: n }, make);
const median = (xs) => quantile(xs, 0.5);

describe('the protocol numbers', () => {
  test('seeds, arrivals, limits: as in the README', () => {
    expect([DEV_SEEDS.first, DEV_SEEDS.count, TEST_SEEDS.first, TEST_SEEDS.count]).toEqual([20261231, 10, 20310101, 30]);
    expect(seedList(DEV_SEEDS).at(-1)).toBe(20261240);
    expect(seedList(TEST_SEEDS).at(-1)).toBe(20310130);
    expect([ARRIVALS, GUESSERS, WRONG_PLACES]).toEqual([2000, 1000000, 0.05]);
    expect(RULES).toEqual({ WRONG_FAR_MAX: 0.005, WRONG_NEAR_MAX: 0.005, AS_GOOD: 0.02, H1_SHARE: 0.5, H2_MAX: 0.001, H3_MIN: 0.8, H4_MAX: 0.001 });
    expect(PHONES).toEqual({
      RADIUS: { outside: { median: 15, sigma: 0.4 }, inside: { median: 40, sigma: 0.5 }, network: { median: 900, sigma: 0.5 } },
      networkOnly: { outside: 0.02, inside: 0.08 }, savedRadiusMax: 1000, home: { lat: 33.6844, lon: 73.0479 },
    });
    expect(WORLDS).toEqual({
      outside: { inside: 0, scale: 1, wild: false }, mixed: { inside: 0.6, scale: 1, wild: false }, inside: { inside: 1, scale: 1, wild: false },
      too_sure: { inside: 0.6, scale: 1.5, wild: false }, wild: { inside: 0.6, scale: 1, wild: true }, worst: { inside: 1, scale: 2, wild: true },
    });
    expect(DISTANCES).toEqual({ honest: [0, 40], next_street: [200, 400], elsewhere: [300, 10000] });
  });
  test('24 different candidates: 3 fixed, 9 margin, 12 probability', () => {
    expect(new Set(CANDIDATES.map(idOf)).size).toBe(24);
    expect(Object.fromEntries(Map.groupBy(CANDIDATES, (c) => c.method).entries().map(([m, l]) => [m, l.length]))).toEqual({ fixed: 3, margin: 9, probability: 12 });
  });
  test('no Math.random and no clock in the simulator and the rules', () => {
    for (const f of ['config.js', 'simulate.js', 'decide.js']) expect(readFileSync(join(DIR, f), 'utf8'), f).not.toMatch(/Math\.random\(|Date\.now\(|new Date\(/);
  });
});

describe('the made-up phones', () => {
  const at = { east: 0, north: 0 };
  const read = (world, n, seed = SEED) => { const rng = createRng(seed); return many(n, () => phoneReading(rng, WORLDS[world], at)); };
  const errors = (list) => list.map((p) => distanceMeters(PHONES.home, p) / p.radius);
  test('the same seed gives the same phones', () => {
    expect(read('mixed', 5)).toEqual(read('mixed', 5));
    expect(read('mixed', 5, SEED + 1)).not.toEqual(read('mixed', 5));
  });
  test('the radii are around the medians, a few phones only know the mobile network', () => {
    expect(median(read('outside', 6000).map((p) => p.radius))).toBeCloseTo(15, -0.5);
    const inside = read('inside', 6000).map((p) => p.radius);
    expect(Math.abs(median(inside) - 42)).toBeLessThan(4);
    const network = inside.filter((r) => r > 300).length / inside.length;
    expect(Math.abs(network - 0.08)).toBeLessThan(0.02);
  });
  test('95% of the real places are inside the radius; not when the phone is too sure', () => {
    const inside = (world) => errors(read(world, 8000)).filter((e) => e <= 1).length / 8000;
    expect(Math.abs(inside('mixed') - 0.95)).toBeLessThan(0.01);
    expect(Math.abs(inside('too_sure') - (1 - 0.05 ** (1 / 1.5 ** 2)))).toBeLessThan(0.015);
    expect(inside('worst')).toBeLessThan(0.65);
  });
  test('wild errors are sometimes very big', () => {
    const over = (world) => errors(read(world, 8000)).filter((e) => e > 2.5).length;
    expect(over('mixed')).toBe(0);
    expect(over('wild')).toBeGreaterThan(20);
  });
});

describe('the made-up arrivals', () => {
  test('a saved place has five decimals and a radius the page accepts', () => {
    const rng = createRng(SEED);
    for (const { saved } of many(2000, () => arrival(rng, 'inside', 'honest'))) {
      expect(saved.radius).toBeLessThanOrEqual(1000);
      for (const x of [saved.lat, saved.lon]) expect(Math.abs(x * 1e5 - Math.round(x * 1e5))).toBeLessThan(1e-5);
    }
  });
  test('the measured distances fit the groups', () => {
    const distances = (group) => { const rng = createRng(SEED); return many(3000, () => { const a = arrival(rng, 'outside', group); return distanceMeters(a.saved, a.reading); }); };
    expect(median(distances('honest'))).toBeLessThan(40);
    expect(Math.abs(median(distances('next_street')) - 300)).toBeLessThan(15);
    expect(Math.abs(median(distances('elsewhere')) - Math.sqrt(300 * 10000))).toBeLessThan(150); // log-uniform
    const over = (group) => distances(group).filter((d) => d > 250).length / 3000; // honest phones that only know the mobile network are among them
    expect(Math.abs(over('wrong_place') - over('honest') - 0.05)).toBeLessThan(0.02);
  });
});

describe('the measuring', () => {
  test('every candidate gets exactly the answer of the website\'s own function', () => {
    const rng = createRng(SEED);
    for (const world of ['mixed', 'worst']) for (const group of GROUPS) for (let i = 0; i < 40; i += 1) {
      const a = arrival(rng, world, group);
      expect(answersFor(a)).toEqual(CANDIDATES.map((rule) => placeResult(a.saved, a.reading, rule)));
    }
  });
  test('one small seed: every share adds up to 1, and fixed never says "cannot tell"', () => {
    const run = evaluateSeed(SEED, { arrivals: 50 });
    const cells = combine([run]);
    expect(Object.keys(cells)).toEqual(CANDIDATES.map(idOf));
    for (const [id, worlds] of Object.entries(cells)) for (const groups of Object.values(worlds)) for (const c of Object.values(groups)) {
      expect(ANSWERS.reduce((s, a) => s + c[a].mean, 0)).toBeCloseTo(1, 5);
      if (id.startsWith('fixed')) expect(c.unclear.mean).toBe(0);
    }
  });
  test('values between the seeds', () => {
    expect(quantile([3, 1, 2], 0.5)).toBe(2);
    expect(quantile([0, 10], 0.025)).toBeCloseTo(0.25, 6);
    expect(quantile([7], 0.975)).toBe(7);
  });
  test('guessing: about five in ten thousand', () => {
    const share = guessers(SEED, 200000) / 200000;
    expect(Math.abs(share - 0.0005)).toBeLessThan(0.0002);
  });
});

// a table of made-up shares: { id: [honest near, honest far, next street near] }
const cellsOf = (rows) => Object.fromEntries(Object.entries(rows).map(([id, [near, far, street, elsewhere = 0]]) => [id, Object.fromEntries(Object.keys(WORLDS).map((w) => [w, {
  honest: { near: { mean: near }, far: { mean: far }, unclear: { mean: 1 - near - far } }, next_street: { near: { mean: street } }, elsewhere: { near: { mean: elsewhere } },
}]))]));
const m = (R, k) => ({ method: 'margin', R, k });
const p = (R, lo, hi) => ({ method: 'probability', R, lo, hi });

describe('the choice', () => {
  const pick = (list, rows) => choose(cellsOf(Object.fromEntries(list.map((c, i) => [idOf(c), rows[i]]))), list);
  test('the best "near" among those that pass; fixed is never chosen', () => {
    const list = [{ method: 'fixed', R: 150 }, m(200, 1), p(200, 0.001, 0.9)];
    expect(pick(list, [[0.99, 0, 0], [0.8, 0.001, 0], [0.9, 0.001, 0]]).rule).toEqual(list[2]);
    expect(pick(list, [[0.99, 0, 0], [0.8, 0.001, 0], [0.9, 0.006, 0]]).rule).toEqual(list[1]); // too many wrongly far
    expect(pick(list, [[0.99, 0, 0], [0.8, 0.005, 0.005], [0.9, 0, 0.0051]]).rule).toEqual(list[1]); // too many from the next street
  });
  test('within two points: margin first, then the smaller circle, then the higher "near"', () => {
    const list = [p(100, 0.001, 0.8), m(200, 1), m(150, 1), m(150, 0.7)];
    expect(pick(list, [[0.9, 0, 0], [0.89, 0, 0], [0.885, 0, 0], [0.889, 0, 0]]).rule).toEqual(list[3]);
    expect(pick(list, [[0.93, 0, 0], [0.89, 0, 0], [0.885, 0, 0], [0.889, 0, 0]]).rule).toEqual(list[0]); // 2 points are over
  });
  test('nobody passes: the fewest wrongly far, and it says so', () => {
    const list = [m(100, 1), p(100, 0.01, 0.8)];
    expect(pick(list, [[0.9, 0.02, 0], [0.9, 0.01, 0]])).toEqual({ rule: list[1], passed: [], none: true });
  });
});

describe('the hypotheses', () => {
  const rule = m(200, 1);
  const of = (ours, fixed, inside = 500) => decide({ cells: cellsOf({ [idOf(rule)]: ours, 'fixed|200': fixed }), rule, guess: { inside, workers: 1000000 } }).map((h) => h.met);
  test('exactly at the borders they are met', () => {
    expect(of([0.8, 0.05, 0, 0.001], [0.9, 0.1, 0], 1000)).toEqual([true, true, true, true]);
    expect(of([0.8, 0, 0, 0], [0.9, 0, 0])).toEqual([true, true, true, true]); // nobody is called far by either rule
  });
  test('just over the borders they fail', () => {
    expect(of([0.799, 0.0501, 0, 0.0011], [0.9, 0.1, 0], 1001)).toEqual([false, false, false, false]);
  });
});

describe('the freeze', () => {
  const files = { 'place.js': 'a' };
  const good = { frozen: { files }, files, commit: 'abc', existing: [] };
  test('the test run refuses without a freeze, after a change, with uncommitted changes, and a second time', () => {
    expect(testRefusal(good)).toBeNull();
    expect(testRefusal({ ...good, frozen: null })).toMatch(/nothing is frozen/);
    expect(testRefusal({ ...good, files: { 'place.js': 'b' } })).toMatch(/changed after the freeze: place\.js/);
    expect(testRefusal({ ...good, commit: 'abc+uncommitted-changes' })).toMatch(/commit first/);
    expect(testRefusal({ ...good, commit: null })).toMatch(/commit first/);
    expect(testRefusal({ ...good, existing: ['SIMULATION-checkin-test-x.json'] })).toMatch(/ONCE/);
  });
  test('the files that a freeze covers', () => {
    expect(Object.keys(fingerprint())).toEqual(['config/placeRule.js', 'services/visits/place.js', 'services/visits/code.js', 'config.js', 'simulate.js', 'decide.js', 'evaluate.js']);
  });
  test('the live rule is the choice of the protocol from the committed development numbers', () => {
    expect(existsSync(join(RESULTS_DIR, DEV_FILE))).toBe(true);
    const dev = JSON.parse(readFileSync(join(RESULTS_DIR, DEV_FILE), 'utf8'));
    expect(dev.label).toBe('SIMULATION');
    expect(dev.seeds).toEqual({ first: 20261231, last: 20261240, count: 10 });
    expect(choose(dev.cells, CANDIDATES).rule).toEqual(PLACE_RULE);
    expect(readdirSync(RESULTS_DIR).every((f) => f.startsWith('SIMULATION-'))).toBe(true);
  });
});
