// Module 8: the simulated attacks around the work record (evaluation/sealed-record). Every number here is a check of the tools, not a
// result. No test in this file uses the protocol's test seeds.
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DEV_SEEDS, RECEIPTS, RULES, SIM, TEST_SEEDS } from '../../evaluation/sealed-record/config.js';
import { simulateYear } from '../../evaluation/sealed-record/world.js';
import { ATTACKS, PARTS, attack, inventedReceipts, keptPhotosOf, targetsOf } from '../../evaluation/sealed-record/attacks.js';
import { METHODS, checksOf, receiptAnswer, verdicts } from '../../evaluation/sealed-record/methods.js';
import { combine, fingerprint, namesPart, receiptChances, testRefusal } from '../../evaluation/sealed-record/evaluate.js';
import { LEFT_OUT, decide } from '../../evaluation/sealed-record/decide.js';
import { createRng } from '../../evaluation/reputation/rng.js';
import { createChainCheck } from '../../services/auditChain.js';
import { recomputedHash } from '../../services/record/entry.js';
import { sealState } from '../../services/record/seal.js';

const SEED = 777001; // not a protocol seed
const BOOKINGS = 30; // a small year
const world = simulateYear({ seed: SEED, bookings: BOOKINGS });
const targets = targetsOf(world);
const honest = checksOf(world);
const picture = JSON.stringify([...world.db.bookings, ...world.db.entries, ...world.db.photos, ...world.db.files, world.db.log]);

describe('the protocol numbers', () => {
  test('seeds: development and test never overlap; the numbers of the README', () => {
    expect([DEV_SEEDS.first, DEV_SEEDS.count, TEST_SEEDS.first, TEST_SEEDS.count]).toEqual([20261227, 10, 20300101, 30]);
    expect([SIM.bookings, SIM.customers, SIM.workers, SIM.recordsFromDay, SIM.priceShare, SIM.secondVersion, SIM.crashShare]).toEqual([120, 40, 25, 30, 0.65, 0.35, 0.01]);
    expect(RECEIPTS).toEqual({ later: [0, 1, 3, 10, 30], shares: [0.05, 0.1, 0.2, 0.5], draws: 400 });
    expect(RULES).toEqual({ H3_SHARE: 0.2, H3_LATER: 10, H3_MIN: 0.95 });
  });
  test('no Math.random and no clock in the simulated year', () => {
    const dir = resolve(import.meta.dirname, '../../evaluation/sealed-record');
    for (const f of ['config.js', 'ledger.js', 'world.js', 'attacks.js', 'methods.js', 'decide.js']) expect(readFileSync(join(dir, f), 'utf8'), f).not.toMatch(/Math\.random\(|Date\.now\(|new Date\(\)|randomBytes/);
  });
  test('the attacks and powers of the README', () => {
    const powers = {};
    for (const { name, power } of ATTACKS) (powers[name] ??= []).push(power);
    const all = ['price', 'day', 'place', 'work', 'person', 'date', 'photo_replaced', 'photo_swapped', 'photo_deleted', 'newest_deleted', 'record_deleted', 'invented_version'];
    expect(powers).toEqual({ ...Object.fromEntries(all.map((n) => [n, [1, 2, 3]])), record_only: [1], seal_copied: [1], old_copy: [2, 3] });
    expect(PARTS).toEqual({ price: 'price', day: 'when', place: 'place', work: 'work', person: 'people', date: 'consent', photo_replaced: 'photo', photo_swapped: 'photo', record_only: 'price' });
  });
});

describe('the simulated year', () => {
  test('the same seed gives the same year, another seed another one', () => {
    const hash = (w) => w.db.log.at(-1).hash;
    expect(hash(simulateYear({ seed: SEED, bookings: BOOKINGS }))).toBe(hash(world));
    expect(hash(simulateYear({ seed: SEED + 1, bookings: BOOKINGS }))).not.toBe(hash(world));
  });
  test('a full year has the shares of the protocol', () => {
    const years = [1, 2].map((i) => simulateYear({ seed: SEED + i }));
    const bookings = years.flatMap((w) => [...w.db.bookings.values()]);
    const share = (f) => bookings.filter(f).length / bookings.length;
    const near = (x, y, by = 0.09) => expect(Math.abs(x - y), `${x} near ${y}`).toBeLessThan(by);
    expect(bookings).toHaveLength(240);
    near(share((b) => b.terms.agreed), 0.65);
    near(share((b) => b.terms.version === 2), 0.65 * 0.35);
    near(share((b) => b.completionMethod === 'both'), 0.85);
    near(share((b) => b.dispute.status === 'decided'), 0.05);
    for (const w of years) {
      for (const later of RECEIPTS.later) expect(w.db.bookings.get(w.plans.at(-1 - later).code).terms.agreed).toBeTruthy();
      const photos = [...w.db.photos.values()].flat();
      expect(photos.some((p) => p.status === 'removed') && photos.some((p) => p.status === 'expired')).toBe(true);
      expect(new Set([...w.db.entries.values()].flat().map((e) => e.keyId)).size).toBe(2); // the key changed in the middle
      // the newest booking is really the newest: nobody writes after its completion
      expect(w.db.log.at(-1).details).toMatchObject({ code: w.plans.at(-1).code, key: 'closed' });
      const start = w.db.bookings.get(w.plans.at(-1).code).createdAt;
      expect(new Set(w.db.log.filter((l) => l.action === 'record.sealed' && l.createdAt >= start).map((l) => l.details.code)).size).toBe(1); // no expired photo in between
      expect(Object.values(checksOf(w).chain.result()).includes(false)).toBe(false);
    }
  });
  test('an honest year raises no alarm and its receipts answer "match"', () => {
    expect(new Set([...honest.codes()].map((c) => honest.result(c).state)).difference(new Set(['sealed', 'none'])).size).toBe(0);
    expect(verdicts(honest, world.receipts)).toEqual(Object.fromEntries(METHODS.map((m) => [m, 'none'])));
    expect(world.receipts.length).toBeGreaterThan(20);
    expect(world.receipts.every((r) => receiptAnswer(honest, r.text) === 'match')).toBe(true);
  });
  test('a year with crashes and a day without a key: sometimes incomplete, never changed', () => {
    const states = [4, 5].flatMap((i) => { const w = simulateYear({ seed: SEED + i, crash: true, bookings: 60 }); const c = checksOf(w); return [...c.codes()].map((code) => c.result(code).state); });
    expect(states).toContain('incomplete');
    expect(states).not.toContain('changed');
  });
  test('stopBefore gives the same year up to that step', () => {
    const old = simulateYear({ seed: SEED, bookings: BOOKINGS, stopBefore: targets.middle });
    expect(old.db.log.length).toBeLessThan(world.db.log.length);
    expect(old.db.log.at(-1).hash).toBe(world.db.log[old.db.log.length - 1].hash);
    expect(old.db.bookings.get(targets.middle).status).toBe('accepted');
  });
});

describe('the attacks', () => {
  const ways = new Map(ATTACKS.flatMap(({ name, power }) => Object.entries(targets).map(([where, code]) => [`${name}|${power}|${where}`, attack(world, name, power, code)])));
  test('power 1 never touches the log; power 2 and 3 leave a log and entries whose hashes are right', () => {
    for (const [id, states] of ways) {
      for (const state of states) {
        if (id.includes('|1|')) { expect(state.db.log).toBe(world.db.log); continue; }
        const chain = createChainCheck();
        expect(state.db.log.map((l) => chain.next(l)).find(Boolean), id).toBeUndefined();
        for (const e of [...state.db.entries.values()].flat()) expect(recomputedHash(e) === e.entryHash, id).toBe(true);
      }
    }
  });
  test('with the key every seal is right; without it nothing is signed with a new seal', () => {
    const known = new Set([...world.db.entries.values()].flat().map((e) => e.sig));
    for (const [id, [state]] of ways) {
      const entries = [...state.db.entries.values()].flat();
      if (id.includes('|3|')) expect(entries.every((e) => sealState(state.keys, e) === 'valid' && state.db.log[e.register.seq - 1].hash === e.register.hash), id).toBe(true);
      else expect(entries.every((e) => e.sig === null || known.has(e.sig)), id).toBe(true);
    }
  });
  test('the expected pattern, on this small year', () => {
    for (const [id, states] of ways) {
      const [name, power, where] = id.split('|');
      const found = states.map((s) => verdicts(checksOf(s, honest), world.receipts));
      const all = (method, f) => found.every((v) => f(v[method]));
      expect(all('log_today', (v) => v === 'none'), id).toBe(true);
      expect(all('log_compared', (v) => v !== 'none'), id).toBe(power === '1' && ['price', 'invented_version', 'seal_copied'].includes(name));
      expect(all('plain_hash', (v) => v !== 'none'), id).toBe(power === '1');
      expect(all('sealed', (v) => v !== 'none'), id).toBe(power !== '3' && !LEFT_OUT.includes(id));
      expect(all('sealed_receipts', (v) => v !== 'none'), id).toBe(!(power === '3' && name === 'invented_version'));
      if (power === '1' && PARTS[name]) expect(states.every((s) => namesPart(checksOf(s, honest).result(targets[where]), name, keptPhotosOf(world, name, targets[where]))), id).toBe(true);
    }
  });
  test('the short way (answers of the honest year used again) gives the same answers as the long way', () => {
    for (const id of ['price|1|middle', 'photo_swapped|2|middle', 'person|3|newest', 'record_deleted|2|newest']) {
      const [state] = ways.get(id);
      const [short, long] = [checksOf(state, honest), checksOf(state)];
      expect([...short.codes()]).toEqual([...long.codes()]);
      for (const code of long.codes()) for (const kind of ['sealed', 'plain']) expect(short.result(code, kind), `${id} ${code}`).toEqual(long.result(code, kind));
    }
  });
  test('the honest year itself is never changed', () => {
    expect(JSON.stringify([...world.db.bookings, ...world.db.entries, ...world.db.photos, ...world.db.files, world.db.log])).toBe(picture);
  });
  test('invented receipts are not ours', () => {
    const list = inventedReceipts(world, createRng(5));
    expect(list).toHaveLength(5);
    for (const text of list) expect(receiptAnswer(honest, text)).toBe('not_ours');
  });
});

describe('numbers', () => {
  test('receipts: the chance that at least one is checked', () => {
    const people = Array.from({ length: 65 }, (_, i) => `p${i}`);
    const run = (holders) => receiptChances({ holders, people, rng: createRng(9), draws: 4000 });
    expect(run([])).toEqual({ independent: [0, 0, 0, 0], people: [0, 0, 0, 0] });
    const one = run(['p1']);
    [0.05, 0.1, 0.2, 0.5].forEach((r, i) => expect(Math.abs(one.independent[i] - r)).toBeLessThan(0.03));
    [3, 7, 13, 33].forEach((k, i) => expect(Math.abs(one.people[i] - k / 65)).toBeLessThan(0.03)); // 65 people x r, rounded
    expect(Math.abs(run(['p1', 'p1', 'p1']).independent[2] - (1 - 0.8 ** 3))).toBeLessThan(0.03);
    expect(Math.abs(run(['p1', 'p1', 'p1']).people[2] - 0.2)).toBeLessThan(0.03); // three receipts of one person are one chance
  });

  const seedRun = (sealed, named = 1) => ({
    honest: { first: { bookings: 4, sealed: 3, none: 1, changed: 0, incomplete: 0, logOk: 4, checks: 4, receipts: 2, receiptsWrong: 0 }, second: { bookings: 4, sealed: 3, none: 0, changed: 0, incomplete: 1, logOk: 4, checks: 4, receipts: 2, receiptsWrong: 0, crashes: 1 } },
    honestMethods: { first: Object.fromEntries(METHODS.map((m) => [m, 'none'])), second: Object.fromEntries(METHODS.map((m) => [m, 'none'])) },
    invented: { tried: 5, accepted: 0 },
    attacks: { 'price|1|middle': { log_today: 'none', log_compared: 'changed', plain_hash: 'changed', sealed, sealed_receipts: sealed === 'none' ? 'receipt' : sealed, named }, 'old_copy|2|middle': Object.fromEntries(METHODS.map((m) => [m, 'none'])) },
    receipts: Object.fromEntries(RECEIPTS.later.map((l) => [l, { problems: 4, holders: 2, independent: [0, 0, 1, 1], people: [0, 0, 1, 1] }])),
    size: { entriesPerBooking: 2 },
  });
  test('shares over the seeds, and the four hypotheses', () => {
    const good = combine([seedRun('changed'), seedRun('incomplete')]);
    expect(good.attacks['price|1|middle']).toMatchObject({ sealed: { changed: 0.5, incomplete: 0.5 }, log_today: { changed: 0, incomplete: 0 }, named: 1 });
    expect(good.honest.first.bookings).toBe(8);
    expect(good.receipts[10].people[0.2]).toEqual({ mean: 1, min: 1, perSeed: [1, 1] });
    expect(decide(good).map((h) => [h.id, h.met])).toEqual([['H1', true], ['H2', true], ['H3', true], ['H4', true]]);
  });
  test('one missed seed, one false alarm, one wrong receipt, or one part that is not named makes a hypothesis fail', () => {
    const met = (runs) => Object.fromEntries(decide(combine(runs)).map((h) => [h.id, h.met]));
    expect(met([seedRun('changed'), seedRun('none')])).toMatchObject({ H1: false, H2: true });
    expect(met([seedRun('changed', 0), seedRun('changed')])).toMatchObject({ H4: false });
    for (const change of [(r) => { r.honest.first.sealed = 2; r.honest.first.incomplete = 1; }, (r) => { r.honest.second.changed = 1; }, (r) => { r.honest.second.receiptsWrong = 1; }, (r) => { r.invented.accepted = 1; }, (r) => { r.honest.first.logOk = 3; }]) {
      const run = seedRun('changed');
      change(run);
      expect(met([run]).H2).toBe(false);
    }
    const few = seedRun('changed');
    few.receipts[10].people[2] = 0.9;
    expect(met([few]).H3).toBe(false);
  });
  test('the test run refuses without the freeze, after a change, with uncommitted changes, and a second time', () => {
    const files = fingerprint();
    const frozen = { files };
    expect(testRefusal({ frozen: null, files, commit: 'abc' })).toMatch(/nothing is frozen/);
    expect(testRefusal({ frozen: { files: { ...files, 'world.js': 'x' } }, files, commit: 'abc' })).toMatch(/world\.js/);
    expect(testRefusal({ frozen, files, commit: 'abc+uncommitted-changes' })).toMatch(/commit first/);
    expect(testRefusal({ frozen, files, commit: null })).toMatch(/commit first/);
    expect(testRefusal({ frozen, files, commit: 'abc', existing: ['x.json'] })).toMatch(/ONCE/);
    expect(testRefusal({ frozen, files, commit: 'abc' })).toBe(null);
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['services/auditChain.js', 'services/record/check.js', 'attacks.js']));
  });
});
