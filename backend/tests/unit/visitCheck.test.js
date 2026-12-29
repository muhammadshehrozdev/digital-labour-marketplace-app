// Module 10: the sealed record of the arrivals (services/visits/visitCheck.js). Pure, with a key made for the test and made-up steps.
import { randomBytes } from 'node:crypto';
import { describe, test, expect } from 'vitest';
import { GENESIS_HASH, computeHash } from '../../services/auditChain.js';
import { buildEntry } from '../../services/record/entry.js';
import { keyRing, sealKeyFromSeed, signSeal } from '../../services/record/seal.js';
import { VISIT_SEALED, checkVisit, visitEvents } from '../../services/visits/visitCheck.js';

const CODE = 'BK-2027-000001';
const at = (minutes) => new Date(Date.UTC(2027, 0, 4, 4) + minutes * 60000);
const oid = (n) => `64b0000000000000000000${String(n).padStart(2, '0')}`;
const key = sealKeyFromSeed(Buffer.alloc(32, 7).toString('base64'));
const ring = keyRing({ current: key });
const DAY = '2027-01-04';

const visit = () => ({
  _id: oid(1), codeTries: 2, days: [{
    day: DAY,
    arrival: { at: at(0), pressedAt: at(-60), late: true, by: 'worker', proof: 'customer', noCode: 'nobody_home', place: 'far', placeAt: at(0), provenAt: at(30), provenBy: 'customer' },
    customerSays: { here: true, at: at(30), noAt: at(10) },
    checklists: [{ at: at(5), answers: [{ item: 'gas', answer: 'not_possible' }] }, { at: at(6), answers: [{ item: 'gas', answer: 'done' }] }],
    end: { at: at(400), pressedAt: at(400), late: false, how: 'work_done' },
  }],
});
const reports = () => [{ _id: oid(5), code: 'SR-2027-000001', role: 'worker', kind: 'danger', text: 'The wires are open', at: at(20), status: 'open' }];

function honest() {
  const s = { visit: visit(), reports: reports(), entries: [], log: [], seq: 40 };
  for (const event of visitEvents(s.visit, s.reports).sort((a, b) => a.eventAt - b.eventAt)) {
    const prev = s.entries.at(-1);
    const entry = buildEntry({ booking: CODE, n: (prev?.n ?? 0) + 1, key: event.key, kind: event.kind, eventAt: event.eventAt, sealedAt: event.eventAt, prev: prev?.entryHash ?? GENESIS_HASH, salt: randomBytes(16).toString('hex'), content: event.content });
    const line = { seq: (s.seq += 3), actor: null, actorRole: 'system', action: VISIT_SEALED, targetType: 'JobVisit', targetId: oid(9), fromState: null, toState: null, reason: null, details: { code: CODE, n: entry.n, key: entry.key, entry: entry.entryHash }, createdAt: event.eventAt, prevHash: 'a'.repeat(64) };
    line.hash = computeHash(line);
    const register = { seq: line.seq, hash: line.hash };
    s.entries.push({ ...entry, register, keyId: key.keyId, sig: signSeal(key, entry.entryHash, register) });
    s.log.push(line);
  }
  s.check = (now = at(5000)) => checkVisit({ code: CODE, visit: s.visit, reports: s.reports, entries: s.entries, log: s.log, keys: ring, now });
  return s;
}
const problems = (s, now) => s.check(now).problems.map((p) => p.code);

test('the steps of a full day: one entry each, the answer sent twice has a number, the first proof is the proof of the moment', () => {
  const events = visitEvents(visit(), reports());
  expect(events.map((e) => e.key)).toEqual([`arrived:${DAY}`, `denied:${DAY}`, `confirmed:${DAY}`, `checklist:${DAY}`, `checklist:${DAY}:2`, `ended:${DAY}`, `report:${oid(5)}`]);
  expect(events[0].content).toEqual({ step: { by: 'worker', day: DAY, proof: 'word', noCode: 'nobody_home', place: 'far', phoneTime: at(-60), late: true } });
  expect(events[2].content).toEqual({ step: { by: 'customer', day: DAY, proof: 'customer' } });
  expect(events.at(-1).content).toEqual({ report: { code: 'SR-2027-000001', by: 'worker', kind: 'danger' }, words: { text: 'The wires are open' } });
});
test('a place that was looked at later is a step of its own', () => {
  const v = visit();
  Object.assign(v.days[0].arrival, { proof: 'code', provenAt: null, provenBy: null, place: 'near', placeAt: at(9) });
  const events = visitEvents(v, []);
  expect(events[0].content.step).toMatchObject({ proof: 'code', place: null });
  expect(events.find((e) => e.kind === 'place')).toEqual({ key: `place:${DAY}`, kind: 'place', eventAt: at(9), content: { step: { by: 'worker', day: DAY, place: 'near' } } });
});
test('nothing private is in an entry: no code, no coordinate, no number of tries', () => {
  const v = { ...visit(), code: '4711', place: { lat: 33.68441, lon: 73.04792, radius: 15 } };
  expect(JSON.stringify(visitEvents(v, reports()))).not.toMatch(/4711|33\.68|73\.04|radius|codeTries/);
});

describe('the check', () => {
  test('honest: sealed; without any step: none', () => {
    expect(honest().check()).toEqual({ state: 'sealed', problems: [], waiting: [], count: 7 });
    expect(checkVisit({ code: CODE, visit: { days: [] }, keys: ring, now: at(0) }).state).toBe('none');
    expect(checkVisit({ code: CODE, visit: null, keys: ring, now: at(0) }).state).toBe('none');
  });
  test.each([
    ['the proof', (s) => { s.visit.days[0].arrival.provenBy = 'worker'; }],
    ['the time of the arrival', (s) => { s.visit.days[0].arrival.at = at(-120); }],
    ['near instead of far', (s) => { s.visit.days[0].arrival.place = 'near'; }],
    ['an answer of the safety list', (s) => { s.visit.days[0].checklists[0].answers[0].answer = 'done'; }],
    ['the words of a report', (s) => { s.reports[0].text = 'Everything is fine'; }],
    ['the end of the day', (s) => { s.visit.days[0].end.how = 'pressed'; }],
  ])('changed: %s', (_, change) => {
    const s = honest();
    change(s);
    expect(s.check().state).toBe('changed');
    expect(problems(s)).toContain('visit_differs');
  });
  test('changed: a day or a report was removed, an entry was removed, the log line was removed', () => {
    for (const change of [(s) => { s.visit.days = []; }, (s) => { s.reports = []; }, (s) => { s.entries.splice(2, 1); }, (s) => { s.log.splice(1, 1); }, (s) => { s.visit = null; }]) {
      const s = honest();
      change(s);
      expect(s.check().state).toBe('changed');
    }
  });
  test('incomplete: a step without an entry; in its first minute it is waiting', () => {
    const s = honest();
    s.visit.days.push({ day: '2027-01-05', arrival: { at: at(1500), pressedAt: at(1500), late: false, by: 'worker', proof: 'word', noCode: 'other', place: null }, checklists: [], customerSays: null, end: null });
    expect(s.check(at(1500.5))).toMatchObject({ state: 'waiting', problems: [] });
    expect(s.check()).toMatchObject({ state: 'incomplete', problems: [{ code: 'step_not_recorded' }] });
  });
});
