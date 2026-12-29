// Module 8: the check of a work record (services/record/check.js). Every problem code comes from a change made by hand.
import { describe, test, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { checkCheckpoint, checkReceipt, checkRecord, checkTypedCode, createLogCheck, indexLog, receiptOf, withoutLogProblem } from '../../services/record/check.js';
import { buildEntry, shortCode, showCode } from '../../services/record/entry.js';
import { keyRing, makeCheckpoint, makeReceipt, sealKeyFromSeed, signSeal } from '../../services/record/seal.js';
import { computeHash } from '../../services/auditChain.js';
import { CODE, LATER, at, fullBooking, makeLedger, terms } from '../helpers/recordLedger.js';

const clone = (x) => structuredClone(x);
const entriesOf = (s) => s.ledger.db.entries.get(CODE);
const photosOf = (s) => s.ledger.db.photos.get(CODE);
const problem = (s, code, over) => s.check(over).problems.find((p) => p.code === code);

describe('an honest record', () => {
  test('is sealed, at every moment of its life', () => {
    expect(fullBooking().check()).toMatchObject({ state: 'sealed', problems: [] });
    const s = makeLedger();
    expect(s.check().state).toBe('none');
    s.offer(0, 'customer');
    expect(s.check().state).toBe('sealed');
    s.accept(1).agree(2, 'worker').offer(3, 'worker', { amount: 3500, total: 3500 });
    expect(s.check().state).toBe('sealed');
    s.agree(4, 'customer').photo(5, 'worker', 'before', 1).removePhoto(6, 1, 'worker', 'own').workDone(30, 'worker').workDone(31, 'customer').close(31);
    expect(s.check()).toMatchObject({ state: 'sealed', problems: [] });
  });
  test('a changed name is not a problem, another person is', () => {
    const s = fullBooking();
    expect(s.check({ people: { customerName: 'Sara Q.', workerName: 'Bilal A. Khan', workerIdCode: 'DLM-2026-0001' } }).state).toBe('sealed');
    expect(problem(s, 'booking_differs', { people: { workerIdCode: 'DLM-2026-0002' } })).toMatchObject({ part: 'people' });
    s.b.customer = '64b000000000000000000077';
    expect(problem(s, 'booking_differs')).toMatchObject({ part: 'people', key: 'agreement:1' });
  });
  test('an outcome changed by a later dispute decision is not a problem', () => {
    const s = makeLedger().accept(1).close(2, { status: 'cancelled', outcome: 'cancelled_by_worker_late', method: null });
    s.decide(30, { type: 'cancellation_fault', decision: 'no_fault', status: 'cancelled', outcome: 'closed_no_fault' });
    expect(s.check()).toMatchObject({ state: 'sealed', problems: [] });
    s.b.outcome = 'cancelled_by_worker_late';
    expect(problem(s, 'booking_differs')).toMatchObject({ part: 'result', key: 'dispute_decided' });
  });
  test('seals of a retired key stay right', () => {
    const s = fullBooking();
    const current = sealKeyFromSeed(randomBytes(32).toString('base64'));
    expect(s.check({ keys: keyRing({ current, retired: [s.key.publicKeyText] }) }).state).toBe('sealed');
    expect(s.check({ keys: keyRing({ current }) })).toMatchObject({ state: 'changed' });
    expect(problem(s, 'key_unknown', { keys: keyRing({ current }) })).toMatchObject({ n: 1 });
  });
});

describe('changed: problems inside the record', () => {
  test('part_changed names the part', () => {
    const s = fullBooking();
    entriesOf(s)[1].content.price.amount = 2000;
    expect(s.check().problems).toEqual([{ code: 'part_changed', n: 2, key: 'agreement:1', part: 'price' }]);
    delete entriesOf(s)[1].content.place;
    expect(s.codes()).toContain('part_changed');
    entriesOf(s)[1].content.extra = { a: 1 };
    expect(s.check().problems.map((p) => p.part)).toEqual(expect.arrayContaining(['price', 'place', 'extra']));
  });
  test('entry_changed', () => {
    const s = fullBooking();
    entriesOf(s)[1].eventAt = at(1).toISOString();
    expect(s.check().problems).toEqual([{ code: 'entry_changed', n: 2, key: 'agreement:1' }]);
  });
  test('link_broken', () => {
    const s = fullBooking();
    const list = entriesOf(s);
    list[2] = { ...list[2], ...buildEntry({ ...list[2], prev: 'a'.repeat(64) }) };
    expect(s.codes()).toContain('link_broken');
    expect(problem(s, 'link_broken')).toMatchObject({ n: 3 });
  });
  test('entry_missing: in the middle, at the end, all of them', () => {
    const middle = fullBooking();
    entriesOf(middle).splice(3, 1);
    expect(problem(middle, 'entry_missing')).toMatchObject({ n: 4, key: 'photo_added:64b000000000000000000052' });
    const end = fullBooking();
    entriesOf(end).pop();
    expect(end.check().problems).toEqual([{ code: 'entry_missing', n: 10, key: 'closed' }]);
    const all = fullBooking();
    entriesOf(all).length = 0;
    expect(all.check()).toMatchObject({ state: 'changed' });
    expect(all.check().problems.every((p) => p.code === 'entry_missing')).toBe(true);
    expect(all.check().problems).toHaveLength(10);
  });
  test('register_differs: the log entry is gone, changed, or names another entry', () => {
    const gone = fullBooking();
    const seq = entriesOf(gone)[1].register.seq;
    const without = gone.ledger.db.log.filter((e) => e.seq !== seq);
    expect(problem(gone, 'register_differs', { log: indexLog(without) })).toMatchObject({ n: 2, seq, sealOk: true });
    const changed = gone.ledger.db.log.map((e) => (e.seq === seq ? { ...e, reason: 'x' } : e));
    expect(problem(gone, 'register_differs', { log: indexLog(changed) })).toMatchObject({ n: 2 });
    const rehashed = gone.ledger.db.log.map((e) => { if (e.seq !== seq) return e; const x = { ...e, reason: 'x' }; return { ...x, hash: computeHash(x) }; });
    expect(problem(gone, 'register_differs', { log: indexLog(rehashed) })).toMatchObject({ n: 2 });
    // somebody changed an entry, took its seal away and wrote a new log entry for it: the old log entry still names the old one
    const twice = makeLedger().accept(1).workDone(2, 'worker').workDone(3, 'customer');
    const [first] = entriesOf(twice);
    entriesOf(twice)[0] = { ...first, ...buildEntry({ ...first, sealedAt: at(4) }), sig: null, keyId: null };
    const again = twice.ledger.log(at(5), { action: 'record.sealed', details: { code: CODE, n: 1, key: first.key, entry: entriesOf(twice)[0].entryHash } });
    entriesOf(twice)[0].register = { seq: again.seq, hash: again.hash };
    expect(problem(twice, 'register_differs')).toMatchObject({ n: 1 });
    // an unsigned entry whose log entry names another hash
    const s = makeLedger().accept(1).workDone(2, 'worker', { stopAfter: 'log' });
    const e = entriesOf(s)[0];
    entriesOf(s)[0] = { ...e, ...buildEntry({ ...e, sealedAt: at(3) }) };
    expect(problem(s, 'register_differs')).toMatchObject({ n: 1 });
  });
  test('seal_invalid: another signature, a seal of another entry, a signature without its register', () => {
    const s = fullBooking();
    const [a, b] = entriesOf(s);
    const stranger = sealKeyFromSeed(randomBytes(32).toString('base64'));
    entriesOf(s)[1] = { ...b, sig: signSeal(stranger, b.entryHash, b.register) };
    expect(s.check().problems).toEqual([{ code: 'seal_invalid', n: 2, key: 'agreement:1' }]);
    entriesOf(s)[1] = { ...b, sig: a.sig, register: a.register };
    expect(s.codes()).toEqual(expect.arrayContaining(['seal_invalid', 'register_differs']));
    entriesOf(s)[1] = { ...b, register: null };
    expect(s.codes()).toContain('seal_invalid');
  });
});

describe('changed: the booking or a photo is not what was sealed', () => {
  const cases = {
    price: (b) => { b.terms.agreed.amount = 2000; },
    conditions: (b) => { b.terms.agreed.note = 'other'; },
    when: (b) => { b.preferredDate = '2027-01-12'; },
    place: (b) => { b.area = 'G-10'; },
    work: (b) => { b.description = 'three rooms'; },
    people: (b) => { b.workerUser = '64b000000000000000000088'; },
    consent: (b) => { b.terms.agreed.agreedAt = at(1); },
  };
  test.each(Object.entries(cases))('booking_differs names the part: %s', (part, change) => {
    const s = fullBooking();
    change(s.b);
    expect(s.check()).toMatchObject({ state: 'changed' });
    expect(problem(s, 'booking_differs')).toEqual({ code: 'booking_differs', n: 2, key: 'agreement:1', part });
  });
  test('the price in the history counts too, also of an older version', () => {
    const s = makeLedger().offer(0, 'customer').accept(1).agree(2, 'worker').offer(3, 'worker', { amount: 3500, total: 3500 }).agree(4, 'customer');
    s.b.termsHistory[1].snapshot.amount = 1;
    expect(s.check().problems).toEqual([{ code: 'booking_differs', n: 2, key: 'agreement:1', part: 'price' }]);
  });
  test('an answered payment, a press, the closing', () => {
    const change = (fn) => { const s = fullBooking(); fn(s.b); return s; };
    expect(problem(change((b) => { b.payments[0].amount = 100; }), 'booking_differs')).toMatchObject({ part: 'payment' });
    const flipped = change((b) => { b.payments[0].status = 'disputed'; });
    expect(flipped.codes()).toEqual(expect.arrayContaining(['booking_differs', 'step_not_recorded']));
    expect(change((b) => { b.payments.length = 0; }).codes()).toEqual(['booking_differs']);
    expect(problem(change((b) => { b.workerConfirmedAt = null; }), 'booking_differs')).toMatchObject({ part: 'step', key: 'work_done:worker' });
    expect(problem(change((b) => { b.workerConfirmedAt = at(20); }), 'booking_differs')).toMatchObject({ part: 'step' });
    expect(problem(change((b) => { b.outcome = 'closed_no_fault'; }), 'booking_differs')).toMatchObject({ part: 'result', key: 'closed' });
    expect(problem(change((b) => { Object.assign(b, { status: 'accepted', closedAt: null, outcome: null }); }), 'booking_differs')).toMatchObject({ part: 'result', key: 'closed' });
    expect(change((b) => { b.acceptedAt = null; }).check().state).toBe('changed');
  });
  test('an older agreed version than the newest sealed one', () => {
    const s = makeLedger().offer(0, 'customer').accept(1).agree(2, 'worker');
    const old = clone(s.b.terms);
    s.offer(3, 'worker', { amount: 3500, total: 3500 }).agree(4, 'customer');
    s.b.terms = old;
    expect(problem(s, 'booking_differs')).toMatchObject({ key: 'agreement:2', part: 'consent' });
    s.b.terms = { status: 'none', version: 0, agreed: null };
    s.b.termsHistory = [];
    expect(s.check().state).toBe('changed');
  });
  test('offer_differs: a waiting offer changed before the other person agreed', () => {
    const s = makeLedger().offer(0, 'customer').accept(1);
    s.b.terms.amount = 2500;
    s.b.terms.total = 2500;
    expect(s.check().problems).toEqual([{ code: 'offer_differs', n: 1, key: 'offer:1', part: 'price' }]);
    s.agree(2, 'worker'); // the server seals what the other person agreed to
    expect(problem(s, 'offer_differs', {})).toMatchObject({ part: 'price' });
    expect(s.check().problems).toContainEqual({ code: 'offer_differs', n: 2, key: 'agreement:1', part: 'price' });
    s.b.termsHistory[0].snapshot.note = 'x';
    expect(s.check().problems).toContainEqual({ code: 'offer_differs', n: 1, key: 'offer:1', part: 'conditions' });
    s.b.termsHistory.shift();
    expect(s.check().problems).toContainEqual({ code: 'offer_differs', n: 1, key: 'offer:1', part: 'step' });
  });
  test('photo_changed, photo_missing, photo_label', () => {
    const id = '64b000000000000000000051';
    const bytes = fullBooking();
    bytes.files.set(id, 'f'.repeat(64));
    expect(bytes.check().problems).toEqual([{ code: 'photo_changed', n: 3, key: `photo_added:${id}`, part: 'photo' }]);
    const facts = fullBooking();
    photosOf(facts)[0].sha256 = 'f'.repeat(64);
    expect(facts.codes()).toEqual(['photo_changed']);
    const noBytes = fullBooking();
    noBytes.files.delete(id);
    expect(noBytes.codes()).toEqual(['photo_missing']);
    const gone = fullBooking();
    photosOf(gone).shift();
    expect(gone.codes()).toEqual(['photo_missing']);
    for (const change of [{ stage: 'after' }, { by: 'customer' }, { at: at(1) }, { booking: '64b000000000000000000099' }]) {
      const s = fullBooking();
      Object.assign(photosOf(s)[0], change);
      expect(s.codes(), JSON.stringify(change)).toEqual(['photo_label']);
    }
  });
  test('a removed photo that is back, and another reason for the removal', () => {
    const s = makeLedger().accept(1).photo(2, 'worker', 'before', 1).removePhoto(4, 1, 'admin', 'person_visible');
    expect(s.check().state).toBe('sealed');
    photosOf(s)[0].removeReason = 'other';
    expect(s.codes()).toEqual(['photo_label']);
    Object.assign(photosOf(s)[0], { status: 'kept', removedAt: null, removedBy: null, removeReason: null });
    s.files.set(photosOf(s)[0]._id, photosOf(s)[0].sha256);
    expect(s.codes()).toEqual(['photo_label']);
  });
  test('a photo that was moved to another booking: a label there, a step without a record here', () => {
    const s = fullBooking();
    photosOf(s)[0].booking = '64b000000000000000000099';
    expect(s.codes()).toEqual(['photo_label']);
    const other = makeLedger().accept(1).workDone(2, 'worker');
    photosOf(other).push({ ...photosOf(s)[0], booking: other.b._id });
    expect(other.check().problems).toEqual([{ code: 'step_not_recorded', key: 'photo_added:64b000000000000000000051' }]);
  });
  test('booking_missing', () => {
    const s = fullBooking();
    s.ledger.db.bookings.delete(CODE);
    expect(s.check().problems).toEqual([{ code: 'booking_missing' }]);
    entriesOf(s).length = 0;
    expect(s.codes()).toContain('booking_missing');
  });
});

describe('incomplete and waiting', () => {
  test('a crash at each point: incomplete, never changed', () => {
    for (const stopAfter of ['nothing', 'entry', 'log']) {
      const s = makeLedger().offer(0, 'customer').accept(1).agree(2, 'worker', { stopAfter }).workDone(3, 'worker').workDone(4, 'customer').close(4);
      const result = s.check();
      expect(result.state, stopAfter).toBe('incomplete');
      expect(result.problems, stopAfter).toEqual([stopAfter === 'nothing' ? { code: 'step_not_recorded', key: 'agreement:1' } : { code: 'not_sealed', n: 2, key: 'agreement:1' }]);
    }
  });
  test('no key: not_sealed, and it stays so', () => {
    const s = makeLedger();
    s.ledger.key = null;
    s.offer(0, 'customer').accept(1);
    s.ledger.key = s.key;
    s.agree(2, 'worker');
    expect(s.check().problems).toEqual([{ code: 'not_sealed', n: 1, key: 'offer:1' }]);
  });
  test('a step written into the database by hand', () => {
    const s = fullBooking();
    const t = terms({ amount: 100, total: 100 });
    s.b.termsHistory.push({ version: 2, by: 'customer', action: 'proposed', at: at(40), snapshot: t }, { version: 2, by: 'worker', action: 'agreed', at: at(41), snapshot: t });
    s.b.terms = { ...t, status: 'agreed', version: 2, agreed: { ...t, version: 2, agreedAt: at(41) } };
    expect(s.check()).toMatchObject({ state: 'incomplete', problems: [{ code: 'step_not_recorded', key: 'offer:2' }, { code: 'step_not_recorded', key: 'agreement:2' }] });
    // a false date before the start does not hide it: version 1 is in the record
    s.b.termsHistory[2].at = at(-500);
    s.b.termsHistory[3].at = at(-499);
    s.b.terms.agreed.agreedAt = at(-499);
    expect(s.check()).toMatchObject({ state: 'incomplete' });
    expect(s.codes()).toEqual(['step_not_recorded', 'step_not_recorded']);
  });
  test('a false date before the start does not hide a step of a booking made after the start', () => {
    const s = makeLedger().accept(1).workDone(2, 'worker');
    const start = { from: at(-10), seq: 1 }; // the records started before this booking was made
    s.b.customerConfirmedAt = at(-500);
    expect(s.check({ start }).problems).toEqual([{ code: 'step_not_recorded', key: 'work_done:customer' }]);
    s.b.customerConfirmedAt = 'rubbish';
    expect(s.check({ start }).problems).toEqual([{ code: 'step_not_recorded', key: 'work_done:customer' }]);
  });
  test('a booking set to completed by hand without a closing date, and an offer that only `terms` knows', () => {
    const s = makeLedger().offer(0, 'customer').accept(1).agree(2, 'worker');
    Object.assign(s.b, { status: 'completed', outcome: 'completed', completedAt: at(9) });
    expect(s.check().problems).toEqual([{ code: 'step_not_recorded', key: 'closed' }]);
    const offer = makeLedger().offer(0, 'customer').accept(1);
    offer.b.terms = { ...terms({ amount: 200, total: 200 }), status: 'proposed', version: 2, proposedBy: 'customer', proposedAt: at(5), agreed: null };
    expect(offer.check().problems).toEqual([{ code: 'step_not_recorded', key: 'offer:2' }]);
    offer.agree(6, 'worker'); // the other person agrees to it: the missing offer stays visible for good
    expect(offer.check()).toMatchObject({ state: 'incomplete', problems: [{ code: 'step_not_recorded', key: 'offer:2' }] });
  });
  test('a false createdAt does not hide a step: the id of the booking holds the time too', () => {
    const made = Math.floor(at(0).getTime() / 1000).toString(16);
    const s = makeLedger({ _id: `${made}0000000000000001` }).accept(1);
    s.b.createdAt = at(-1000);
    s.b.workerConfirmedAt = at(-900);
    expect(s.check({ start: { from: at(-10), seq: 1 } }).problems).toEqual([{ code: 'step_not_recorded', key: 'work_done:worker' }]);
  });
  test('steps from before the start are not a problem', () => {
    const s = makeLedger({ createdAt: at(-100) });
    s.offer(-99, 'customer', {}, false).accept(-98).agree(-97, 'worker', false).workDone(1, 'worker');
    expect(s.check()).toMatchObject({ state: 'sealed', problems: [], before: ['offer:1', 'agreement:1'] });
    const old = makeLedger({ createdAt: at(-100) });
    old.offer(-99, 'customer', {}, false).accept(-98).agree(-97, 'worker', false);
    expect(old.check({ start: { from: at(0), seq: 1 } })).toMatchObject({ state: 'none', problems: [], before: ['offer:1', 'agreement:1'] });
    expect(old.check({ start: null })).toMatchObject({ state: 'none', problems: [] });
  });
  test('a photo without an entry and without a log entry is a step without a record, not a change', () => {
    const s = fullBooking().photo(40, 'worker', 'after', 5, false);
    expect(s.check()).toMatchObject({ state: 'incomplete', problems: [{ code: 'step_not_recorded', key: 'photo_added:64b000000000000000000055' }] });
  });
  test('waiting: younger than one minute; a date in the future is not young', () => {
    const s = makeLedger().offer(0, 'customer').accept(1).agree(2, 'worker', { stopAfter: 'log' });
    expect(s.check({ now: new Date(at(2).getTime() + 30000) })).toMatchObject({ state: 'waiting', problems: [] });
    expect(s.check({ now: new Date(at(2).getTime() + 61000) }).state).toBe('incomplete');
    const step = makeLedger().accept(1).workDone(2, 'worker').workDone(3, 'customer', { stopAfter: 'nothing' });
    expect(step.check({ now: new Date(at(3).getTime() + 1000) }).state).toBe('waiting');
    expect(step.check({ now: at(-24) }).state).toBe('incomplete');
  });
  test('changed goes before incomplete', () => {
    const s = fullBooking().photo(40, 'worker', 'after', 5, false);
    s.b.area = 'x';
    expect(s.check()).toMatchObject({ state: 'changed' });
    expect(s.codes()).toEqual(expect.arrayContaining(['booking_differs', 'step_not_recorded']));
  });
  test('damaged entries never stop the check', () => {
    const s = fullBooking();
    s.ledger.db.entries.set(CODE, [{}, { n: 'x', key: null }, { n: 2, key: 'agreement:1', content: null, parts: 5, register: 'no', sig: {} }, { n: 1e9, key: 'zzz', content: 'x' }]);
    expect(s.check().state).toBe('changed');
    expect(s.check().problems.length).toBeLessThan(200);
  });
});

describe('the receipt', () => {
  const find = (s, over) => () => ({ entries: entriesOf(s) ?? [], log: indexLog(s.ledger.db.log), result: s.check(over) });
  const receipt = (s) => receiptOf(s.key, entriesOf(s), s.check());

  test('match, with the number of later steps', () => {
    const s = makeLedger().offer(0, 'customer').accept(1).agree(2, 'worker');
    const early = receipt(s);
    s.photo(3, 'worker', 'before', 1).workDone(4, 'worker');
    expect(checkReceipt(early, { keys: s.ring, find: find(s) })).toEqual({ result: 'match', n: 2, kind: 'agreement', eventAt: at(2).toISOString(), newer: 2, incomplete: false });
    expect(checkReceipt(receipt(s), { keys: s.ring, find: find(s) })).toMatchObject({ result: 'match', newer: 0, kind: 'work_done' });
  });
  test('problem: something was changed, the record is gone, the log was rewritten', () => {
    const s = fullBooking();
    const mine = receipt(s);
    const ask = () => checkReceipt(mine, { keys: s.ring, find: find(s) });
    expect(ask().result).toBe('match');
    s.b.terms.agreed.amount = 1;
    expect(ask()).toEqual({ result: 'problem' });
    s.b.terms.agreed.amount = 3000;
    expect(ask().result).toBe('match');
    entriesOf(s).pop();
    expect(ask()).toEqual({ result: 'problem' });
    expect(checkReceipt(mine, { keys: s.ring, find: () => null })).toEqual({ result: 'problem' });
  });
  test('not_ours: invented, another key, broken text', () => {
    const s = fullBooking();
    const other = sealKeyFromSeed(randomBytes(32).toString('base64'));
    const e = entriesOf(s).at(-1);
    const ask = (text) => checkReceipt(text, { keys: s.ring, find: find(s) }).result;
    expect(ask(makeReceipt(other, { booking: CODE, n: e.n, entryHash: e.entryHash, register: e.register }))).toBe('not_ours');
    expect(ask(receipt(s).replace('.10.', '.9.'))).toBe('not_ours');
    expect(ask(receipt(s).slice(0, 80))).toBe('not_ours');
    expect(ask('')).toBe('not_ours');
  });
  test('a retired key still counts', () => {
    const s = fullBooking();
    const mine = receipt(s);
    const keys = keyRing({ current: sealKeyFromSeed(randomBytes(32).toString('base64')), retired: [s.key.publicKeyText] });
    expect(checkReceipt(mine, { keys, find: find(s, { keys }) }).result).toBe('match');
  });
  test('is never made over a changed record, and only for an entry with a right seal', () => {
    const s = fullBooking();
    s.b.area = 'x';
    expect(receipt(s)).toBe(null);
    const unsigned = makeLedger().offer(0, 'customer', {}, { stopAfter: 'log' });
    expect(receipt(unsigned)).toBe(null);
    unsigned.accept(1).agree(2, 'worker').workDone(3, 'worker', { stopAfter: 'log' });
    const r = receipt(unsigned);
    expect(r.split('.')[1]).toBe('2'); // the newest SEALED entry
    expect(checkReceipt(r, { keys: unsigned.ring, find: find(unsigned) })).toMatchObject({ result: 'match', incomplete: true, newer: 1 });
    expect(receiptOf(null, entriesOf(fullBooking()), fullBooking().check())).toBe(null); // no key
  });
  test('typed codes: match or cannot_say, never more', () => {
    const s = fullBooking();
    const e = entriesOf(s)[1];
    const ask = (typed) => checkTypedCode({ booking: CODE, n: 2, code: showCode(shortCode(e.entryHash)), ...typed }, { find: find(s) });
    expect(ask({})).toMatchObject({ result: 'match', kind: 'agreement', newer: 8 });
    expect(ask({ code: showCode(shortCode(e.entryHash)).toLowerCase() }).result).toBe('match');
    for (const bad of [{ n: 3 }, { n: 99 }, { code: 'AAAA' }, { code: showCode(shortCode('ab'.repeat(32))) }]) expect(ask(bad)).toEqual({ result: 'cannot_say' });
    expect(checkTypedCode({ booking: 'BK-2027-999999', n: 2, code: showCode(shortCode(e.entryHash)) }, { find: () => null })).toEqual({ result: 'cannot_say' });
    s.b.area = 'x';
    expect(ask({})).toEqual({ result: 'cannot_say' });
  });
});

describe('the whole log', () => {
  const run = (log, entries = []) => { const c = createLogCheck(); for (const e of log) c.next(e); return c.result(entries); };
  test('in order; the newest entry; the sealed entries', () => {
    const s = fullBooking();
    const r = run(s.ledger.db.log, entriesOf(s).map((e) => ({ ...e, sealOk: true })));
    expect(r).toMatchObject({ ok: true, count: s.ledger.db.log.length, seq: s.ledger.db.log.length, hash: s.ledger.db.log.at(-1).hash });
  });
  test('an entry that was edited: the first wrong place', () => {
    const s = fullBooking();
    const log = clone(s.ledger.db.log);
    log[3].reason = 'x';
    expect(run(log)).toMatchObject({ ok: false, badSeq: 4, problemCode: 'content_changed' });
  });
  test('a checkpoint: match, problem, not_ours', () => {
    const s = fullBooking();
    const read = (log) => { const c = createLogCheck(); for (const e of log) c.next(e); return { log: c.result(), hashAt: c.hashAt }; };
    const file = makeCheckpoint(s.key, { seq: 6, hash: s.ledger.db.log[5].hash, entries: 4, at: at(50) });
    const ask = (log, entries = 10, f = file) => checkCheckpoint(f, { keys: s.ring, ...read(log), entries });
    expect(ask(s.ledger.db.log)).toEqual({ result: 'match', seq: 6, at: at(50).toISOString() });
    expect(ask(s.ledger.db.log, 3).result).toBe('problem'); // entries are never deleted
    expect(ask(s.ledger.db.log.slice(0, 5)).result).toBe('problem');
    const early = clone(s.ledger.db.log);
    early[2].reason = 'x';
    expect(ask(early).result).toBe('problem');
    const late = clone(s.ledger.db.log);
    late[8].reason = 'x';
    expect(ask(late).result).toBe('match'); // wrong after the checkpoint: the log check says that
    expect(ask(s.ledger.db.log, 10, { ...file, seq: 7 })).toEqual({ result: 'not_ours' });
    expect(ask(s.ledger.db.log, 10, null)).toEqual({ result: 'not_ours' });
  });
  test('a log that was rewritten with right hashes: the first seal that does not agree, once', () => {
    const s = fullBooking();
    const log = clone(s.ledger.db.log);
    for (let i = 3; i < log.length; i += 1) {
      if (i === 3) log[i].reason = 'x';
      log[i].prevHash = log[i - 1].hash;
      log[i].hash = computeHash(log[i]);
    }
    expect(run(log)).toMatchObject({ ok: true });
    const seals = entriesOf(s).map((e) => ({ ...e, sealOk: true }));
    expect(run(log, seals)).toMatchObject({ ok: false, badSeq: 4, problemCode: 'rewritten' });
    // the booking itself is not listed when the log is the only thing that changed
    const single = checkRecord(s.input({ log: indexLog(log) }));
    expect(single.state).toBe('changed');
    expect(withoutLogProblem(single)).toMatchObject({ state: 'sealed', problems: [] });
    s.b.area = 'x';
    expect(withoutLogProblem(checkRecord(s.input({ log: indexLog(log) })))).toMatchObject({ state: 'changed', problems: [{ code: 'booking_differs', part: 'place' }] });
  });
});

test('LATER is later than every step', () => expect(LATER > at(100)).toBe(true));
