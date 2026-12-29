// Module 8, the seals: every step of a booking gets its entry through the real API; a crash, a missing key or a raw change in the
// database is said openly by the check, and nothing is ever repaired. Synthetic accounts, in-memory MongoDB.
import { describe, test, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import AuditLog from '../../models/AuditLog.js';
import Booking from '../../models/Booking.js';
import RecordCheck from '../../models/RecordCheck.js';
import WorkRecordEntry from '../../models/WorkRecordEntry.js';
import { createApp } from '../../app.js';
import { writeAudit, verifyAuditChain } from '../../services/audit.js';
import { sweepBookings } from '../../services/booking/sweep.js';
import { pktDate } from '../../services/booking/schedule.js';
import { checkLog, checkMany, sealStep } from '../../services/record/record.js';
import { runRecordCheck } from '../../services/record/daily.js';
import { computeHash } from '../../services/auditChain.js';
import { WORK_RECORD } from '../../config/workRecord.js';
import { startTestDb, stopTestDb } from '../helpers/testDb.js';
import { api } from '../helpers/api.js';
import { acceptedBooking, act, arrive, completedBooking, makeAdmin, makeCustomer, makeWorker, request, shiftBooking } from '../helpers/module4.js';
import { OFFER, agree, checkOf, codeOf, entriesOf, keysOf, post, propose, rawBooking, rawEntry, soon } from '../helpers/module8.js';

let app;
let admin;
let worker;
let customer;
const KEY = process.env.SEAL_KEY;
beforeAll(async () => {
  await startTestDb();
  app = createApp();
  [admin, worker, customer] = [await makeAdmin(app), await makeWorker(app, { whatsapp: '03215550099' }), await makeCustomer(app)];
}, 120000);
afterAll(stopTestDb);
beforeEach(async () => { for (const M of [AuditLog, Booking, RecordCheck, WorkRecordEntry]) await M.collection.deleteMany({}); });
afterEach(() => { vi.restoreAllMocks(); process.env.SEAL_KEY = KEY; });
const ok = (res, status = 200) => { if (res.status !== status) throw new Error(`${res.status} ${JSON.stringify(res.body)}`); return res.body.booking; };
const pay = async (id, status) => {
  const p = ok(await post(app, customer, `/api/bookings/${id}/payments`, { kind: 'final', amount: 2000, method: 'cash', paidOn: pktDate(new Date()) }), 201).payments.at(-1);
  ok(await post(app, worker, `/api/bookings/${id}/payments/${p._id}/${status === 'confirmed' ? 'confirm' : 'dispute'}`, status === 'confirmed' ? {} : { reason: 'wrong_amount', note: 'a private note' }));
  return p._id;
};

describe('every step gets its entry', () => {
  test('from the request with an offer to the completion: the entries, their seals and the log', async () => {
    const b = await request(app, customer, worker, { offer: OFFER, description: 'دو ساکٹ 🙂' });
    expect(await keysOf(b._id)).toEqual(['offer:1']);
    expect(await checkOf(b._id)).toMatchObject({ state: 'sealed' });
    ok(await act(app, worker, b._id, 'accept'));
    ok(await agree(app, worker, b._id, 1));
    ok(await propose(app, worker, b._id, { amount: 3000, baseVersion: 1 }), 200);
    ok(await agree(app, customer, b._id, 2));
    const [paid, refused] = [await pay(b._id, 'confirmed'), await pay(b._id, 'disputed')];
    ok(await act(app, worker, b._id, 'confirm-done'));
    ok(await act(app, customer, b._id, 'confirm-done'));
    expect(await keysOf(b._id)).toEqual(['offer:1', 'agreement:1', 'offer:2', 'agreement:2', `payment:${paid}:confirmed`, `payment:${refused}:disputed`, 'work_done:worker', 'work_done:customer', 'closed']);
    const entries = await entriesOf(b._id);
    entries.forEach((e, i) => expect(e).toMatchObject({ n: i + 1, prev: i ? entries[i - 1].entryHash : '0'.repeat(64), register: { seq: expect.any(Number) }, keyId: expect.any(String), sig: expect.any(String) }));
    expect(entries[1].content).toMatchObject({ people: { worker: { workerId: worker.code, name: 'Bilal Ahmed (synthetic)' }, customer: { name: 'Sara K.' } }, work: { description: 'دو ساکٹ 🙂' }, place: { city: 'Islamabad', area: 'G-9 Markaz' }, price: { amount: 2500 }, consent: { version: 1, offeredBy: 'customer', agreedBy: 'worker' } });
    expect(entries[3].content.price.amount).toBe(3000);
    expect(await checkOf(b._id)).toMatchObject({ state: 'sealed', problems: [], sealed: [1, 2, 3, 4, 5, 6, 7, 8, 9] });
    expect((await verifyAuditChain()).ok).toBe(true);
    expect(await AuditLog.countDocuments({ action: 'record.started' })).toBe(1);
    // privacy: none of this is in an entry or in a log entry about it
    const text = JSON.stringify([entries, await AuditLog.find({ action: /^record\./ }).lean()]);
    for (const secret of [customer.phone, worker.phone, '03215550099', '@example.com', 'a private note', 'Sara Khan']) expect(text).not.toContain(secret);
  });

  test('no price: no agreement, but a record of the steps; a booking that was never accepted has none', async () => {
    const b = await completedBooking(app, customer, worker);
    expect(await keysOf(b._id)).toEqual(['work_done:worker', 'work_done:customer', 'closed']);
    const declined = await request(app, customer, worker);
    ok(await act(app, worker, declined._id, 'decline'));
    expect(await keysOf(declined._id)).toEqual([]);
    expect(await checkOf(declined._id)).toMatchObject({ state: 'none' });
  });

  test('a cancellation, a dispute that is decided later, and a contested completion that the decision closes', async () => {
    const cancelled = await acceptedBooking(app, customer, worker);
    ok(await act(app, worker, cancelled._id, 'cancel', { reason: 'cannot_come' }));
    ok(await act(app, worker, cancelled._id, 'dispute', { reasonCode: 'not_my_fault', note: '' }));
    ok(await api(app, admin.cookie).patch(`/api/admin/bookings/${cancelled._id}/dispute`).send({ decision: 'no_fault', note: 'Both agreed.' }));
    expect(await keysOf(cancelled._id)).toEqual(['closed', 'dispute_decided']);
    expect(await checkOf(cancelled._id)).toMatchObject({ state: 'sealed' });

    const contested = await acceptedBooking(app, customer, worker);
    ok(await act(app, worker, contested._id, 'confirm-done'));
    ok(await act(app, customer, contested._id, 'contest-done', { reasonCode: 'work_not_done' }));
    ok(await api(app, admin.cookie).patch(`/api/admin/bookings/${contested._id}/dispute`).send({ decision: 'work_done', note: 'The photos show the work.' }));
    expect(await keysOf(contested._id)).toEqual(['work_done:worker', 'dispute_decided', 'closed']);
    expect(await checkOf(contested._id)).toMatchObject({ state: 'sealed' });
  });

  test('the timers: a completion made by the server is sealed; an expired request is not', async () => {
    const b = await acceptedBooking(app, customer, worker);
    ok(await act(app, worker, b._id, 'confirm-done'));
    await sweepBookings({ now: new Date(Date.now() + 80 * 3600000) });
    expect((await Booking.findById(b._id).lean()).completionMethod).toBe('auto');
    expect(await keysOf(b._id)).toEqual(['work_done:worker', 'closed']);
    const r = await request(app, customer, worker);
    await shiftBooking(r._id, 24 * 10);
    await sweepBookings({});
    expect(await keysOf(r._id)).toEqual([]);
  });

});

describe('two requests at the same moment', () => {
  test('two agrees: one entry; two different steps: two linked entries', async () => {
    const b = await request(app, customer, worker, { offer: OFFER });
    ok(await act(app, worker, b._id, 'accept'));
    const both = await Promise.all([agree(app, worker, b._id, 1), agree(app, worker, b._id, 1)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await keysOf(b._id)).toEqual(['offer:1', 'agreement:1']);
    await arrive(app, worker, b._id); // Module 10: before the race
    await Promise.all([act(app, worker, b._id, 'confirm-done'), act(app, customer, b._id, 'confirm-done')]);
    const keys = await keysOf(b._id);
    expect([...keys].sort()).toEqual(['agreement:1', 'closed', 'offer:1', 'work_done:customer', 'work_done:worker']);
    expect(await checkOf(b._id)).toMatchObject({ state: 'sealed', problems: [] });
  });
  test('the same step sealed twice: the second call changes nothing', async () => {
    const b = await completedBooking(app, customer, worker);
    const before = await entriesOf(b._id);
    const log = await AuditLog.countDocuments();
    const now = await Booking.findById(b._id).lean();
    expect(await sealStep(now, ['closed'], now.closedAt)).toBe(true);
    // a call that does not come from the step itself (its time is another one) is refused
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await sealStep(now, ['closed'], new Date(now.closedAt.getTime() + 5000))).toBe(false);
    expect(await entriesOf(b._id)).toEqual(before);
    expect(await AuditLog.countDocuments()).toBe(log);
  });
});

describe('a failure never stops a person', () => {
  const failing = (model, name, when = () => true) => { const real = model[name].bind(model); return vi.spyOn(model, name).mockImplementation((...a) => (when(...a) ? Promise.reject(new Error('mocked')) : real(...a))); };
  const cases = {
    'before the entry': [() => failing(WorkRecordEntry, 'create'), [{ code: 'step_not_recorded', key: 'agreement:1' }]],
    'after the entry': [() => failing(AuditLog, 'create', (e) => e.action === 'record.sealed'), [{ code: 'not_sealed', n: 2, key: 'agreement:1' }]],
    'after the log entry': [() => failing(WorkRecordEntry, 'setSeal'), [{ code: 'not_sealed', n: 2, key: 'agreement:1' }]],
  };
  test.each(Object.entries(cases))('a crash %s: the step is saved, the record is incomplete, and it is never sealed later', async (_, [crash, problems]) => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const b = await request(app, customer, worker, { offer: OFFER });
    ok(await act(app, worker, b._id, 'accept'));
    const mock = crash();
    expect((await agree(app, worker, b._id, 1)).body.booking.terms.status).toBe('agreed');
    mock.mockRestore();
    expect(await checkOf(b._id, new Date())).toMatchObject({ state: 'waiting' });
    expect(await checkOf(b._id)).toMatchObject({ state: 'incomplete', problems });
    const line = quiet.mock.calls.flat().join(' ');
    for (const secret of [customer.phone, 'Sara', 'Bilal', '@']) expect(line).not.toContain(secret);
    // the daily job, a look at the page and a later step do not repair it
    await runRecordCheck({ now: soon() });
    await api(app, customer.cookie).get(`/api/bookings/${b._id}`);
    ok(await act(app, worker, b._id, 'confirm-done'));
    expect(await checkOf(b._id)).toMatchObject({ state: 'incomplete', problems });
  });
  test('no key: the entries are there without a signature, also after the key is back', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    process.env.SEAL_KEY = '';
    const b = await request(app, customer, worker, { offer: OFFER });
    process.env.SEAL_KEY = KEY;
    ok(await act(app, worker, b._id, 'accept'));
    ok(await agree(app, worker, b._id, 1));
    const [first, second] = await entriesOf(b._id);
    expect(first).toMatchObject({ register: { seq: expect.any(Number) }, keyId: null, sig: null });
    expect(second.sig).toBeTruthy();
    expect(await checkOf(b._id)).toMatchObject({ state: 'incomplete', problems: [{ code: 'not_sealed', n: 1, key: 'offer:1' }] });
  });
  test('the model refuses every change; the seal is written once', async () => {
    const b = await request(app, customer, worker, { offer: OFFER });
    const [e] = await entriesOf(b._id);
    for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete']) await expect(WorkRecordEntry[op]({ _id: e._id }, { $set: { n: 9 } }), op).rejects.toThrow('append-only');
    expect(await WorkRecordEntry.setSeal(e._id, { register: { seq: 1, hash: 'x' }, keyId: 'x', sig: 'x' })).toBe(false);
    expect(await entriesOf(b._id)).toEqual([e]);
  });
});

describe('raw changes in the database', () => {
  const agreed = async () => {
    const b = await request(app, customer, worker, { offer: OFFER });
    ok(await act(app, worker, b._id, 'accept'));
    ok(await agree(app, worker, b._id, 1));
    return b;
  };
  test('the agreed price; an entry; an entry that is gone; the whole booking', async () => {
    const b = await agreed();
    const code = await codeOf(b._id);
    await rawBooking(b._id, { $set: { 'terms.agreed.amount': 1000 } });
    expect((await checkOf(b._id)).problems).toEqual([{ code: 'booking_differs', n: 2, key: 'agreement:1', part: 'price' }]);
    await rawBooking(b._id, { $set: { 'terms.agreed.amount': 2500 } });
    expect((await checkOf(b._id)).state).toBe('sealed');
    await rawEntry({ booking: code, n: 2 }, { $set: { 'content.price.amount': 1000 } });
    expect((await checkOf(b._id)).problems).toEqual([{ code: 'part_changed', n: 2, key: 'agreement:1', part: 'price' }]);
    await WorkRecordEntry.collection.deleteOne({ booking: code, n: 2 });
    expect((await checkOf(b._id)).problems).toEqual([{ code: 'entry_missing', n: 2, key: 'agreement:1' }]);
    await Booking.collection.deleteOne({ code });
    expect((await checkMany({ now: soon() })).found).toMatchObject([{ booking: code, state: 'changed', problems: expect.arrayContaining([{ code: 'booking_missing' }]) }]);
  });
  test('a waiting offer changed before the other person agrees: the agreement does not fit the sealed offer', async () => {
    const b = await request(app, customer, worker, { offer: OFFER });
    ok(await act(app, worker, b._id, 'accept'));
    await rawBooking(b._id, { $set: { 'terms.amount': 900, 'terms.total': 900 } });
    expect((await checkOf(b._id)).problems).toEqual([{ code: 'offer_differs', n: 1, key: 'offer:1', part: 'price' }]);
    ok(await agree(app, worker, b._id, 1));
    expect((await checkOf(b._id)).problems).toContainEqual({ code: 'offer_differs', n: 2, key: 'agreement:1', part: 'price' });
  });
  test('a step written by hand is never sealed: not by the daily job, not by a page, not by a later step', async () => {
    const b = await agreed();
    const doc = await Booking.findById(b._id).lean();
    const at = new Date();
    const snapshot = { ...doc.termsHistory[0].snapshot, amount: 100, total: 100 };
    await rawBooking(b._id, {
      $push: { termsHistory: { $each: [{ version: 2, by: 'customer', action: 'proposed', at, snapshot }, { version: 2, by: 'worker', action: 'agreed', at, snapshot }] } },
      $set: { 'terms.version': 2, 'terms.amount': 100, 'terms.total': 100, 'terms.agreed': { ...snapshot, version: 2, agreedAt: at } },
    });
    const wanted = [{ code: 'step_not_recorded', key: 'offer:2' }, { code: 'step_not_recorded', key: 'agreement:2' }];
    expect(await checkOf(b._id)).toMatchObject({ state: 'incomplete', problems: wanted });
    await runRecordCheck({ now: soon() });
    await api(app, customer.cookie).get(`/api/bookings/${b._id}`);
    ok(await act(app, worker, b._id, 'confirm-done'));
    expect(await keysOf(b._id)).toEqual(['offer:1', 'agreement:1', 'work_done:worker']);
    expect(await checkOf(b._id)).toMatchObject({ state: 'incomplete', problems: wanted });
  });
  test('steps from before the first seal are not a problem', async () => {
    const b = await agreed();
    await WorkRecordEntry.collection.deleteMany({});
    await AuditLog.collection.deleteMany({});
    await shiftBooking(b._id, 48);
    const doc = await Booking.findById(b._id).lean();
    const back = (d) => new Date(d.getTime() - 48 * 3600000);
    await rawBooking(b._id, { $set: { 'terms.agreed.agreedAt': back(doc.terms.agreed.agreedAt), 'terms.proposedAt': back(doc.terms.proposedAt), termsHistory: doc.termsHistory.map((h) => ({ ...h, at: back(h.at) })) } });
    expect(await checkOf(b._id)).toMatchObject({ state: 'none', problems: [] });
  });
});

// Found by the independent review: somebody writes a step into the database BEFORE the real step with the same key happens. The
// server must not sign the prepared line when the real step comes. (The simulated attacks did not contain this one.)
describe('a step prepared by hand is never signed', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
  const signedPrices = async (id) => (await entriesOf(id)).filter((e) => e.sig).map((e) => e.content.price?.amount ?? e.content.payment?.amount ?? null);
  test('an agreement at another price, waiting in the history with a later date', async () => {
    const b = await request(app, customer, worker, { offer: OFFER });
    ok(await act(app, worker, b._id, 'accept'));
    ok(await agree(app, worker, b._id, 1));
    const snapshot = { ...(await Booking.findById(b._id).lean()).termsHistory[0].snapshot, amount: 99999, total: 99999 };
    const [offered, agreed] = [new Date(Date.now() + 1500), new Date(Date.now() + 3000)];
    await rawBooking(b._id, { $push: { termsHistory: { $each: [{ version: 2, by: 'customer', action: 'proposed', at: offered, snapshot }, { version: 2, by: 'worker', action: 'agreed', at: agreed, snapshot }] } } });
    ok(await propose(app, customer, b._id, { amount: 3000, baseVersion: 1 }));
    await rawBooking(b._id, { $pull: { termsHistory: { version: 2, 'snapshot.amount': 3000 } } }); // the other person still sees 3,000
    expect(ok(await agree(app, worker, b._id, 2)).terms.agreed.amount).toBe(3000); // the step of the two people is not stopped
    expect(await signedPrices(b._id)).toEqual([2500, 2500]);
    // the attacker makes the booking fit the false line
    await rawBooking(b._id, { $pull: { termsHistory: { version: 2, 'snapshot.amount': 3000 } } });
    await rawBooking(b._id, { $set: { 'terms.amount': 99999, 'terms.total': 99999, 'terms.proposedAt': offered, 'terms.agreed': { ...snapshot, version: 2, agreedAt: agreed } } });
    expect((await checkOf(b._id)).state).not.toBe('sealed');
  });
  test('a payment with the number of a real one', async () => {
    const b = await completedBooking(app, customer, worker);
    const p = ok(await post(app, customer, `/api/bookings/${b._id}/payments`, { kind: 'final', amount: 2000, method: 'cash', paidOn: pktDate(new Date()) }), 201).payments.at(-1);
    const real = (await Booking.findById(b._id).lean()).payments[0];
    await rawBooking(b._id, { $push: { payments: { ...real, amount: 88888, status: 'confirmed', respondedAt: new Date(Date.now() + 3000) } } });
    ok(await post(app, worker, `/api/bookings/${b._id}/payments/${p._id}/confirm`, {}));
    expect(await signedPrices(b._id)).not.toContain(88888);
    await rawBooking(b._id, { $pull: { payments: { amount: 2000 } } });
    expect((await checkOf(b._id)).state).not.toBe('sealed');
  });
});

// A person presses a button while the check is reading: an honest step must never look like a change.
describe('a real step in the middle of a check', () => {
  // the step happens just before this query is sent
  const stepBefore = (Model, step) => {
    const real = Model.find.bind(Model);
    vi.spyOn(Model, 'find').mockImplementationOnce((...args) => {
      const calls = [];
      const query = new Proxy({}, { get: (_, name) => (name === 'then'
        ? (yes, no) => step().then(() => calls.reduce((q, [f, a]) => q[f](...a), real(...args))).then(yes, no)
        : (...a) => { calls.push([name, a]); return name === 'cursor' ? (async function* later() { await step(); yield* calls.reduce((q, [f, x]) => q[f](...x), real(...args)); }()) : query; }) });
      return query;
    });
  };
  test.each([['the log', AuditLog], ['the entries', WorkRecordEntry], ['the booking', Booking]])('before %s is read', async (_, Model) => {
    const b = await request(app, customer, worker, { offer: OFFER });
    ok(await act(app, worker, b._id, 'accept'));
    ok(await agree(app, worker, b._id, 1));
    await arrive(app, worker, b._id); // Module 10: before the counting begins
    stepBefore(Model, async () => ok(await act(app, worker, b._id, 'confirm-done')));
    expect(['sealed', 'waiting']).toContain((await checkOf(b._id, new Date())).state);
    expect((await checkOf(b._id)).state).toBe('sealed');
  });
  test.each([['the log', AuditLog], ['the entries', WorkRecordEntry]])('the whole log: before %s are read', async (_, Model) => {
    const b = await acceptedBooking(app, customer, worker);
    ok(await act(app, worker, b._id, 'confirm-done'));
    stepBefore(Model, async () => ok(await act(app, customer, b._id, 'confirm-done')));
    expect(await checkLog()).toMatchObject({ ok: true, badSeals: 0 });
  });
});

describe('the check of all bookings and the daily job', () => {
  test('one booking with damaged data never stops the check of the others', async () => {
    const [damaged, changed] = [await completedBooking(app, customer, worker), await completedBooking(app, customer, worker)];
    await rawBooking(damaged._id, { $set: { payments: {} } });
    await rawBooking(changed._id, { $set: { outcome: 'closed_no_fault' } });
    expect(await checkMany({ now: soon() })).toMatchObject({ checked: 2, states: { changed: 2 }, found: [{ booking: damaged.code, state: 'changed', problems: [{ code: 'booking_differs' }] }, { booking: changed.code }] });
    expect(await runRecordCheck({ now: soon() })).toMatchObject({ checked: 2, changed: 2, finished: true });
  });
  test('the log: an edited entry; a rewritten log is reported once, with the first wrong place', async () => {
    const a = await completedBooking(app, customer, worker);
    const b = await completedBooking(app, customer, worker);
    expect(await checkLog()).toMatchObject({ ok: true, entries: 6, unsigned: 0 });
    expect(await checkMany({ now: soon() })).toMatchObject({ checked: 2, states: { sealed: 2 }, found: [], next: null });
    const list = await AuditLog.find().sort({ seq: 1 }).lean();
    const from = list.findIndex((l) => l.action === 'record.sealed');
    await AuditLog.collection.updateOne({ _id: list[from]._id }, { $set: { reason: 'x' } });
    expect(await checkLog()).toMatchObject({ ok: false, badSeq: from + 1, problemCode: 'content_changed' });
    // now the attacker also computes every hash again
    let prevHash = list[from].prevHash;
    for (const l of list.slice(from)) {
      const fixed = { ...l, reason: l === list[from] ? 'x' : l.reason, prevHash };
      fixed.hash = computeHash(fixed);
      prevHash = fixed.hash;
      await AuditLog.collection.updateOne({ _id: l._id }, { $set: { reason: fixed.reason, prevHash: fixed.prevHash, hash: fixed.hash } });
    }
    expect((await verifyAuditChain()).ok).toBe(true);
    expect(await checkLog()).toMatchObject({ ok: false, badSeq: from + 1, problemCode: 'rewritten' });
    expect(await checkMany({ now: soon() })).toMatchObject({ checked: 2, found: [] }); // reported once, not for every booking
    expect((await checkOf(a._id)).state).toBe('changed'); // the page of one booking says it
    expect((await checkOf(b._id)).state).toBe('changed');
  });
  test('a second log entry that names another entry stays a problem of the booking', async () => {
    const b = await completedBooking(app, customer, worker);
    await writeAudit({ action: 'record.sealed', targetType: 'Booking', targetId: b._id, details: { code: await codeOf(b._id), n: 1, key: 'work_done:worker', entry: 'f'.repeat(64) } });
    expect((await checkMany({ now: soon() })).found).toMatchObject([{ state: 'changed', problems: [{ code: 'register_differs', n: 1 }] }]);
  });
  test('in pages, with `next`; the daily job goes on where the time was over and keeps the newest 30 results', async () => {
    for (let i = 0; i < 3; i += 1) await completedBooking(app, customer, worker);
    const one = await checkMany({ limit: 2, now: soon() });
    expect(one).toMatchObject({ checked: 2, next: expect.stringMatching(/^BK-/) });
    expect(await checkMany({ limit: 2, after: one.next, now: soon() })).toMatchObject({ checked: 1, next: null });

    expect(await runRecordCheck({ now: soon(), budgetMs: 0, page: 2 })).toMatchObject({ checked: 1, finished: false });
    expect(await runRecordCheck({ now: soon(), budgetMs: 60000, page: 1 })).toMatchObject({ checked: 2, finished: true, changed: 0, incomplete: 0, logOk: true });
    expect(await runRecordCheck({ now: soon(), budgetMs: 60000 })).toMatchObject({ checked: 3, finished: true });
    await RecordCheck.insertMany(Array.from({ length: 40 }, (_, i) => ({ at: new Date(i * 1000), ms: 1, checked: 0 })));
    await runRecordCheck({ now: soon() });
    expect(await RecordCheck.countDocuments()).toBe(WORK_RECORD.CHECKS_KEPT);
  });
  test('the cron answers as before, with the new fields; a failing check never stops it', async () => {
    const b = await completedBooking(app, customer, worker);
    await rawBooking(b._id, { $set: { area: 'x', outcome: 'closed_no_fault' } });
    const { runDaily } = await import('../../controllers/cronController.js');
    const run = async () => { let body; await runDaily({}, { set() {}, json: (x) => { body = x; } }); return body; };
    expect(await run()).toMatchObject({ ok: true, swept: { expired: 0 }, refreshed: 1, photos: { expired: 0, cleaned: 0 }, records: { checked: 1, changed: 1, incomplete: 0, logOk: true, finished: true } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(RecordCheck, 'create').mockRejectedValue(new Error('mocked'));
    expect(await run()).toMatchObject({ ok: true, refreshed: 1, records: null });
  });
});

