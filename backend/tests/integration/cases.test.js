// Module 9: a case from the report to the decision, over HTTP. Synthetic accounts and words, in-memory MongoDB.
import { describe, test, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import AuditLog from '../../models/AuditLog.js';
import Booking from '../../models/Booking.js';
import CaseEntry from '../../models/CaseEntry.js';
import DisputeCase from '../../models/DisputeCase.js';
import Notification from '../../models/Notification.js';
import User from '../../models/User.js';
import WorkRecordEntry from '../../models/WorkRecordEntry.js';
import { createApp } from '../../app.js';
import { startTestDb, stopTestDb } from '../helpers/testDb.js';
import { acceptedBooking, act, completedBooking, makeAdmin, makeCustomer, makeWorker, shiftBooking } from '../helpers/module4.js';
import { checkOf, get, post, rawBooking } from '../helpers/module8.js';
import {
  adminCase, adminPatch, adminPost, agreedPrice, answer, caseCheck, caseKeys, claim, decide, disputedPayment, newCase, openCase, rawCase, readCase, recordPayment, threeDaysLater, versionOf,
} from '../helpers/module9.js';

let app;
let admin;
let admin2;
let worker;
let customer;
let stranger;
beforeAll(async () => {
  await startTestDb();
  app = createApp();
  [admin, admin2, worker, customer, stranger] = [await makeAdmin(app), await makeAdmin(app), await makeWorker(app), await makeCustomer(app), await makeCustomer(app, { name: 'Other Person (synthetic)' })];
}, 120000);
afterAll(stopTestDb);
beforeEach(async () => { for (const M of [AuditLog, Booking, CaseEntry, DisputeCase, Notification, WorkRecordEntry]) await M.collection.deleteMany({}); });
afterEach(() => vi.restoreAllMocks());

const code = (res) => [res.status, res.body.code];
const completed = () => completedBooking(app, customer, worker);
const bookingOf = async (who, id) => (await get(app, who, `/api/bookings/${id}`)).body.booking;
const notesOf = async (who) => (await Notification.find({ user: who.user._id }).sort({ createdAt: 1, _id: 1 }).lean()).map((n) => [n.type, n.params]);

test('GET /api/meta/cases: the cards of every kind, which claims carry an amount, and the limits', async () => {
  const { status, body } = await get(app, customer, '/api/meta/cases');
  expect(status).toBe(200);
  expect(Object.keys(body.cards)).toEqual(['payment', 'quality', 'overcharge', 'damage', 'behaviour', 'completion_contested', 'no_show_contested', 'cancellation_fault']);
  expect(body.cards.payment).toEqual(['paid', 'not_paid', 'price', 'extra_cost']);
  expect(Object.keys(body.claims)).toHaveLength(14);
  expect(body.claims).toMatchObject({ paid: 'amount', cancelled: 'who', damage: null });
  expect(body).toMatchObject({ answerDays: 3, textMax: 500, recording: { seconds: 60 } });
});

describe('a complaint about bad work, from the report to the decision', () => {
  test('both speak, the admin asks, gets a reply and decides; every step is sealed and told to the right person', async () => {
    const b = await completed();
    expect((await bookingOf(customer, b._id)).caseActions).toEqual({ open: ['quality', 'overcharge', 'damage', 'behaviour'], payments: [] });
    const res = await openCase(app, customer, b._id, { text: 'Water still comes out of the wall', claims: [claim('bad_quality'), claim('not_finished')] });
    expect(res.status).toBe(201);
    const c = res.body.case;
    expect(c).toMatchObject({ code: expect.stringMatching(/^DC-\d{4}-\d{6}$/), kind: 'quality', status: 'open', openedBy: 'customer', me: 'customer', answer: null, decision: null, booking: { _id: b._id, code: b.code } });
    expect(c.statement).toMatchObject({ card: 'bad_quality', text: 'Water still comes out of the wall', claims: [claim('bad_quality'), claim('not_finished')] });
    expect(new Date(c.answerDueAt) - new Date(c.openedAt)).toBe(3 * 24 * 3600000);

    const seen = (await bookingOf(worker, b._id));
    expect(seen.cases).toEqual([{ _id: c._id, code: c.code, kind: 'quality', status: 'open', openedBy: 'customer', openedAt: c.openedAt, answerDueAt: c.answerDueAt, answered: false, payment: null, decision: null, needsMe: true }]);
    expect(seen.caseActions).toEqual({ open: [], payments: [] }); // one open case at a time
    expect((await readCase(app, worker, c._id)).body.case).toMatchObject({ me: 'worker', statement: { text: 'Water still comes out of the wall' }, actions: { answer: true, withdraw: false, reply: [] } });

    expect(code(await decide(app, admin, c._id, { decision: 'right' }))).toEqual([409, 'CASE_WAITING']);
    const answered = await answer(app, worker, c._id, { stance: 'disagree', card: 'finished', text: 'I did all of it', claims: [claim('finished')] });
    expect(answered.status).toBe(200);
    expect((await bookingOf(customer, b._id)).cases[0]).toMatchObject({ answered: true, needsMe: false });
    expect(answered.body.case).toMatchObject({ answer: { stance: 'disagree', card: 'finished', claims: [claim('finished')] }, actions: { answer: false } });
    expect(code(await answer(app, worker, c._id, { text: 'again' }))).toEqual([409, 'CASE_ANSWERED']);

    const asked = await adminPost(app, admin, c._id, 'questions', { to: 'customer', code: 'what_is_wrong' });
    expect(asked.status).toBe(200);
    const own = (await readCase(app, customer, c._id)).body.case;
    expect(own.questions).toEqual([{ _id: expect.any(String), code: 'what_is_wrong', text: '', askedAt: expect.any(String), dueAt: expect.any(String), reply: null }]);
    expect(own.actions.reply).toEqual([own.questions[0]._id]);
    expect((await readCase(app, worker, c._id)).body.case.questions).toEqual([]); // not his question
    expect((await post(app, customer, `/api/cases/${c._id}/questions/${own.questions[0]._id}/reply`, { text: 'The paint falls off' })).status).toBe(200);
    expect(code(await post(app, customer, `/api/cases/${c._id}/questions/${own.questions[0]._id}/reply`, { text: 'more' }))).toEqual([409, 'CASE_QUESTION_ANSWERED']);
    expect(code(await post(app, worker, `/api/cases/${c._id}/questions/${own.questions[0]._id}/reply`, { text: 'x' }))).toEqual([404, 'CASE_QUESTION_NOT_FOUND']);

    const done = await decide(app, admin, c._id, { decision: 'partly_right', note: 'One wall needs new paint.' });
    expect(done.status).toBe(200);
    for (const who of [customer, worker]) {
      expect((await readCase(app, who, c._id)).body.case).toMatchObject({ status: 'decided', decision: { result: 'partly_right', amount: null, note: 'One wall needs new paint.' }, actions: { answer: false, withdraw: false, reply: [], record: [] } });
      expect((await bookingOf(who, b._id)).cases[0]).toMatchObject({ status: 'decided', decision: { result: 'partly_right', amount: null }, needsMe: false });
    }
    expect(await caseKeys(c._id)).toEqual(['opened', 'answer', `question:${own.questions[0]._id}`, `reply:${own.questions[0]._id}`, 'decided']);
    expect(await caseCheck(c._id)).toMatchObject({ state: 'sealed', problems: [] });
    expect(await checkOf(b._id)).toMatchObject({ state: 'sealed', problems: [] }); // the work record of the booking has not changed

    const params = { bookingId: b._id, bookingCode: b.code, caseId: c._id, reasonCode: 'quality' };
    expect((await notesOf(worker)).filter(([type]) => type.startsWith('case_'))).toEqual([['case_opened', expect.objectContaining(params)], ['case_decided', expect.objectContaining({ ...params, outcome: 'partly_right' })]]);
    expect((await notesOf(customer)).filter(([type]) => type.startsWith('case_')).map(([type]) => type)).toEqual(['case_answered', 'case_question', 'case_decided']);
    expect((await Notification.distinct('user')).map(String).sort()).toEqual([customer, worker].map((p) => String(p.user._id)).sort()); // an admin has no list of notifications: the queue shows whose turn it is
    const actions = (await AuditLog.find({ action: /^case\./ }).sort({ seq: 1 }).lean()).map((l) => l.action).filter((a) => a !== 'case.sealed');
    expect(actions).toEqual(['case.opened', 'case.answered', 'case.question', 'case.replied', 'case.decided']);
  });
  test('the booking goes on while a case is open: a payment can be written down and confirmed', async () => {
    const b = await completed();
    await newCase(app, customer, b._id);
    const id = await recordPayment(app, customer, b._id);
    expect((await post(app, worker, `/api/bookings/${b._id}/payments/${id}/confirm`, {})).status).toBe(200);
    expect((await post(app, customer, `/api/bookings/${b._id}/review`, { rating: 3 })).status).toBe(201);
  });
});

describe('what the server refuses', () => {
  test('somebody else, the wrong role, the wrong kind, a second case', async () => {
    const b = await completed();
    expect(code(await openCase(app, stranger, b._id))).toEqual([404, 'BOOKING_NOT_FOUND']);
    expect((await openCase(app, {}, b._id)).status).toBe(401);
    expect((await openCase(app, admin, b._id)).status).toBe(403);
    expect(code(await openCase(app, worker, b._id))).toEqual([403, 'FORBIDDEN']);
    expect(code(await openCase(app, customer, b._id, { kind: 'completion_contested', card: 'finished' }))).toEqual([400, 'CASE_KIND_INVALID']);
    expect(code(await openCase(app, customer, b._id, { card: 'paid' }))).toEqual([400, 'CASE_CARD_INVALID']);
    const c = await newCase(app, customer, b._id);
    expect(code(await openCase(app, worker, b._id, { kind: 'damage', card: 'damage', claims: [claim('damage')] }))).toEqual([409, 'CASE_OPEN_EXISTS']);
    for (const run of [() => readCase(app, stranger, c._id), () => answer(app, stranger, c._id, { text: 'x' }), () => post(app, stranger, `/api/cases/${c._id}/withdraw`, {})]) expect(code(await run())).toEqual([404, 'CASE_NOT_FOUND']);
    expect((await readCase(app, {}, c._id)).status).toBe(401);
    for (const who of [customer, worker]) {
      expect((await adminCase(app, who, c._id)).status).toBe(403);
      expect((await adminPatch(app, who, c._id, 'decision', { decision: 'right', note: 'long enough', version: 0 })).status).toBe(403);
    }
    expect(code(await answer(app, customer, c._id, { text: 'x' }))).toEqual([403, 'FORBIDDEN']); // the opener has already spoken
    await post(app, customer, `/api/cases/${c._id}/withdraw`, {});
    expect(code(await openCase(app, customer, b._id))).toEqual([409, 'CASE_EXISTS']); // each kind once
  });
  test('the words: contact data, a CNIC number, too long; claims that do not fit; nothing said at all', async () => {
    const b = await completed();
    const body = (over) => openCase(app, customer, b._id, over);
    expect(code(await body({ text: 'call me 0300 1234567' }))).toEqual([400, 'TEXT_HAS_CONTACT_INFO']);
    expect(code(await body({ text: 'my card 12345-1234567-1' }))[0]).toBe(400);
    expect(code(await body({ text: 'x'.repeat(501) }))).toEqual([400, 'TEXT_TOO_LONG']);
    for (const claims of [[claim('late')], [claim('bad_quality', 500)], [{ kind: 'bad_quality', who: 'me' }], [claim('extra_cost', 0)], [claim('extra_cost', 1.5)], [claim('finished'), claim('finished')], 'x', undefined]) expect((await body({ claims })).status, JSON.stringify(claims)).toBe(400);
    expect((await body({ extra: 1 })).status).toBe(400);
    expect(code(await body({ card: null, text: '', claims: [] }))).toEqual([400, 'CASE_EMPTY']);
    expect(await DisputeCase.countDocuments()).toBe(0);
    // "Something else" with a greeting: no claim is found, and the person can still send it
    const c = await newCase(app, customer, b._id, { card: null, text: 'Assalam o alaikum', claims: [] });
    expect(c.statement).toMatchObject({ card: null, claims: [] });
    expect(code(await answer(app, worker, c._id))).toEqual([400, 'CASE_EMPTY']);
    expect((await answer(app, worker, c._id, { stance: 'agree' })).status).toBe(200);
  });
  test('the time is over; the work was never accepted; the booking changed while the form was open', async () => {
    const b = await completed();
    await shiftBooking(b._id, 24 * 15);
    expect((await bookingOf(customer, b._id)).caseActions).toEqual({ open: [], payments: [] });
    const late = await openCase(app, customer, b._id);
    expect([...code(late), late.body.params]).toEqual([400, 'CASE_WINDOW_PASSED', { days: 14 }]);
    const running = await acceptedBooking(app, customer, worker);
    expect(code(await openCase(app, customer, running._id))).toEqual([400, 'CASE_NOT_ALLOWED']); // bad work: only after completion
    await agreedPrice(app, customer, worker, running._id);
    const paymentId = await recordPayment(app, customer, running._id);
    expect(code(await openCase(app, customer, running._id, { kind: 'payment', paymentId, card: 'paid', claims: [claim('paid', 2500)] }))).toEqual([400, 'CASE_NOT_ALLOWED']); // nobody said it is not right
    expect(code(await openCase(app, customer, running._id, { kind: 'payment', paymentId: 'a'.repeat(24), card: 'paid', claims: [claim('paid')] }))).toEqual([404, 'PAYMENT_NOT_FOUND']);
    expect((await openCase(app, customer, running._id, { paymentId })).status).toBe(400); // a payment only in a payment case
  });
  test('no new case while an old dispute is open; an old dispute is not blocked by a new case', async () => {
    const b = await acceptedBooking(app, customer, worker);
    await newCase(app, customer, b._id, { kind: 'damage', card: 'damage', claims: [claim('damage')] });
    await act(app, worker, b._id, 'confirm-done');
    expect((await act(app, customer, b._id, 'contest-done', { note: 'Not done' })).status).toBe(200);
    expect(await DisputeCase.countDocuments({ booking: b._id, status: 'open' })).toBe(2);
    const worker2 = await makeWorker(app);
    const other = await acceptedBooking(app, customer, worker2);
    await act(app, worker2, other._id, 'confirm-done');
    await act(app, customer, other._id, 'contest-done', {});
    expect(code(await openCase(app, customer, other._id, { kind: 'damage', card: 'damage', claims: [claim('damage')] }))).toEqual([400, 'DISPUTE_OPEN']);
  });
  test('two requests at the same time open one case; two answers at the same time give one answer', async () => {
    const b = await completed();
    const both = await Promise.all([openCase(app, customer, b._id), openCase(app, worker, b._id, { kind: 'damage', card: 'damage', claims: [claim('damage')] }), openCase(app, customer, b._id)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    const c = both.find((r) => r.status === 201).body.case;
    const other = c.openedBy === 'customer' ? worker : customer;
    const answers = await Promise.all([1, 2, 3].map((i) => answer(app, other, c._id, { text: `answer ${i}` })));
    expect(answers.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(await caseCheck(c._id)).toMatchObject({ state: 'sealed' });
  });
});

describe('after the three days, withdrawing, an account that is suspended', () => {
  test('the admin may decide without an answer; a late answer still counts while the case is open', async () => {
    const b = await completed();
    const c = await newCase(app, customer, b._id);
    await threeDaysLater(c._id);
    expect((await answer(app, worker, c._id, { text: 'sorry, I was away' })).status).toBe(200);
    const b2 = await completedBooking(app, customer, worker, { skillId: 'elec_solar' });
    const c2 = await newCase(app, customer, b2._id);
    await threeDaysLater(c2._id);
    expect((await decide(app, admin, c2._id, { decision: 'cannot_say' })).status).toBe(200);
    expect(code(await answer(app, worker, c2._id, { text: 'too late' }))).toEqual([409, 'CASE_CLOSED']);
  });
  test('"We solved it ourselves": only the opener, only before the end', async () => {
    const b = await completed();
    const c = await newCase(app, customer, b._id);
    expect(code(await post(app, worker, `/api/cases/${c._id}/withdraw`, {}))).toEqual([403, 'FORBIDDEN']);
    const res = await post(app, customer, `/api/cases/${c._id}/withdraw`, {});
    expect(res.body.case).toMatchObject({ status: 'withdrawn', decision: null });
    expect(code(await post(app, customer, `/api/cases/${c._id}/withdraw`, {}))).toEqual([409, 'CASE_CLOSED']);
    expect(code(await decide(app, admin, c._id, { decision: 'right' }))).toEqual([409, 'CASE_CLOSED']);
    expect((await notesOf(worker)).at(-1)[0]).toBe('case_withdrawn');
    expect(await caseCheck(c._id)).toMatchObject({ state: 'sealed' });
    expect((await openCase(app, customer, b._id, { kind: 'damage', card: 'damage', claims: [claim('damage')] })).status).toBe(201); // another kind
  });
  test('solved by one person: the other one can still ask an admin about the same thing; nobody can do it twice', async () => {
    const b = await completed();
    const behaviour = { kind: 'behaviour', card: 'behaviour', claims: [claim('behaviour')] };
    const solve = async (who) => { const c = await newCase(app, who, b._id, behaviour); expect((await post(app, who, `/api/cases/${c._id}/withdraw`, {})).status).toBe(200); return c; };
    const first = await solve(customer);
    expect((await bookingOf(customer, b._id)).caseActions.open).not.toContain('behaviour');
    expect((await bookingOf(worker, b._id)).caseActions.open).toContain('behaviour');
    await solve(worker);
    for (const who of [customer, worker]) expect(code(await openCase(app, who, b._id, behaviour))).toEqual([409, 'CASE_EXISTS']);
    expect(await caseCheck(first._id)).toMatchObject({ state: 'sealed', problems: [] });
  });
  test('one of the two accounts is suspended: the admin can still ask and decide', async () => {
    const [w, c1] = [await makeWorker(app), await makeCustomer(app)];
    const b = await completedBooking(app, c1, w);
    const c = await newCase(app, c1, b._id);
    await User.updateOne({ _id: w.user._id }, { $set: { status: 'suspended' } });
    expect((await answer(app, w, c._id, { text: 'x' })).status).toBeGreaterThanOrEqual(401);
    await threeDaysLater(c._id);
    expect((await adminPost(app, admin, c._id, 'questions', { to: 'worker', text: 'What did you repair?' })).status).toBe(200);
    expect((await decide(app, admin, c._id, { decision: 'right' })).status).toBe(200);
  });
});

describe('payments', () => {
  const paymentCase = async (who, { by = customer, other = worker, card = 'not_paid', claims = [claim('not_paid')] } = {}) => {
    const b = await completed();
    // the price must be agreed before the work is done, so it is written into the finished booking here
    await rawBooking(b._id, { $set: { 'terms.agreed': { version: 1, amount: 2500, unit: 'job', quantity: 1, total: 2500, agreedAt: new Date() } } });
    const paymentId = await disputedPayment(app, by, other, b._id);
    expect((await bookingOf(who, b._id)).caseActions.payments).toEqual([paymentId]);
    return { b, paymentId, c: await newCase(app, who, b._id, { kind: 'payment', paymentId, card, claims }) };
  };
  test.each([
    ['received', undefined, { state: 'paid', confirmedPaid: 2500, balance: 0 }, 2500, null],
    ['not_received', undefined, { state: 'not_paid', confirmedPaid: 0, balance: 2500 }, 0, 'customer'],
    ['other_amount', 1000, { state: 'part_paid', confirmedPaid: 1000, balance: 1500 }, 1000, null],
    ['cannot_say', undefined, { state: 'not_paid', confirmedPaid: 0, balance: 2500 }, 0, null],
  ])('decided "%s": balance, earnings and the stored state change; the status of the record and the work record do not', async (decision, amount, summary, earned, against) => {
    const { b, paymentId, c } = await paymentCase(worker);
    expect(c.payment).toEqual({ id: paymentId, amount: 2500, recordedBy: 'customer' });
    const before = await bookingOf(worker, b._id);
    expect(before.paymentSummary.state).toBe('has_dispute');
    await answer(app, customer, c._id, { stance: 'disagree', card: 'paid', claims: [claim('paid', 2500)] });
    const res = await decide(app, admin, c._id, { decision, ...(amount ? { amount } : {}) });
    expect(res.status).toBe(200);
    expect(res.body.case).toMatchObject({ paymentApplied: true, decision: { result: decision, amount: amount ?? null } });
    const after = await bookingOf(worker, b._id);
    expect(after.paymentSummary).toMatchObject({ ...summary, disputed: 0 });
    expect(after.payments[0]).toMatchObject({ status: 'disputed', decision: { result: decision, amount: amount ?? null, caseCode: c.code } });
    expect((await get(app, worker, '/api/workers/me/earnings')).body.thisMonth.confirmed).toBe(earned);
    expect((await Booking.findById(b._id).lean()).paymentState).toBe(summary.state);
    expect(after.caseActions.payments).toEqual([]); // decided once
    expect({ ...after, payments: 0, paymentSummary: 0, cases: 0, caseActions: 0, updatedAt: 0 }).toEqual({ ...before, payments: 0, paymentSummary: 0, cases: 0, caseActions: 0, updatedAt: 0 });
    expect((await checkOf(b._id)).problems.filter((p) => p.part === 'payment')).toEqual([]);
    expect(await caseCheck(c._id)).toMatchObject({ state: 'sealed' });
    const stored = await DisputeCase.findById(c._id).lean();
    expect(stored.countedAgainst ? String(stored.countedAgainst) : null).toBe(against ? customer.user._id : null);
  });
  test('the work record stays "sealed" after a decision (a whole booking made through the app)', async () => {
    const b = await acceptedBooking(app, customer, worker);
    await agreedPrice(app, customer, worker, b._id);
    const paymentId = await disputedPayment(app, customer, worker, b._id);
    const c = await newCase(app, customer, b._id, { kind: 'payment', paymentId, card: 'paid', claims: [claim('paid', 2500)] });
    await threeDaysLater(c._id);
    await decide(app, admin, c._id, { decision: 'received' });
    expect(await checkOf(b._id)).toMatchObject({ state: 'sealed', problems: [] });
    // the page of the work record names the decision next to the mark of the person
    expect((await get(app, worker, `/api/bookings/${b._id}/record`)).body.record.payments).toEqual([expect.objectContaining({ status: 'disputed', decision: { result: 'received', amount: null } })]);
    await rawBooking(b._id, { $set: { 'payments.0.status': 'confirmed' } });
    expect((await checkOf(b._id)).state).toBe('changed'); // this is why the status is never touched
  });
  test('the second write fails: the case is decided, the page says so, and "apply" repairs it; pressing it again changes nothing', async () => {
    const { b, c } = await paymentCase(worker);
    await answer(app, customer, c._id, { stance: 'disagree' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const spy = vi.spyOn(Booking, 'updateOne').mockRejectedValue(new Error('no connection'));
    const res = await decide(app, admin, c._id, { decision: 'received' });
    expect([res.status, res.body.case.status, res.body.case.paymentApplied]).toEqual([200, 'decided', false]);
    expect((await caseCheck(c._id)).problems).toEqual([{ code: 'decision_not_applied', key: 'decided' }]);
    spy.mockRestore();
    expect((await bookingOf(worker, b._id)).paymentSummary.state).toBe('has_dispute');
    // nobody has to open the case by chance: it stands first among the open ones until it is finished
    await newCase(app, customer, (await completedBooking(app, customer, worker, { skillId: 'elec_solar' }))._id);
    const queue = (await get(app, admin, '/api/admin/cases')).body;
    expect(queue.cases.map((x) => [x.code === c.code, x.status, x.unfinished])).toEqual([[true, 'decided', true], [false, 'open', false]]);
    expect(queue.counts).toMatchObject({ open: 1 });
    const applied = await adminPost(app, admin, c._id, 'apply', {});
    expect([applied.status, applied.body.case.paymentApplied]).toEqual([200, true]);
    expect((await bookingOf(worker, b._id)).paymentSummary.state).toBe('paid');
    expect((await get(app, admin, '/api/admin/cases')).body.cases.map((x) => x.unfinished)).toEqual([false]);
    const stored = await Booking.findById(b._id).lean();
    expect((await adminPost(app, admin, c._id, 'apply', {})).status).toBe(200);
    expect(await Booking.findById(b._id).lean()).toEqual(stored);
    expect(await caseCheck(c._id)).toMatchObject({ state: 'sealed' });
  });
  test('a crash after the booking was written but before the case knows it: "apply" only notes it', async () => {
    const { b, c } = await paymentCase(worker);
    await threeDaysLater(c._id);
    await decide(app, admin, c._id, { decision: 'received' });
    await DisputeCase.updateOne({ _id: c._id }, { $set: { paymentApplied: false } });
    const { moneyVersion } = await Booking.findById(b._id).lean();
    expect((await adminPost(app, admin, c._id, 'apply', {})).body.case.paymentApplied).toBe(true);
    expect((await Booking.findById(b._id).lean()).moneyVersion).toBe(moneyVersion);
  });
  test('never paid: the worker can say so without a record; "still owed" names an amount and changes no number', async () => {
    const b = await completed();
    expect(code(await openCase(app, worker, b._id, { kind: 'payment', card: 'not_paid', claims: [claim('not_paid')] }))).toEqual([400, 'CASE_NOT_ALLOWED']); // no price was agreed
    await rawBooking(b._id, { $set: { 'terms.agreed': { version: 1, amount: 2500, unit: 'job', quantity: 1, total: 2500, agreedAt: new Date() } } });
    expect((await bookingOf(worker, b._id)).caseActions.open).toEqual(['payment', 'damage', 'behaviour']);
    expect((await bookingOf(customer, b._id)).caseActions.open).not.toContain('payment');
    const c = await newCase(app, worker, b._id, { kind: 'payment', card: 'not_paid', claims: [claim('not_paid', 2500)] });
    await threeDaysLater(c._id);
    expect(code(await decide(app, admin, c._id, { decision: 'received' }))).toEqual([400, 'CASE_DECISION_INVALID']); // there is no record to decide about
    expect(code(await decide(app, admin, c._id, { decision: 'still_owed' }))).toEqual([400, 'CASE_AMOUNT_REQUIRED']);
    expect(code(await decide(app, admin, c._id, { decision: 'nothing_owed', amount: 5 }))).toEqual([400, 'CASE_AMOUNT_NOT_HERE']);
    const before = (await bookingOf(worker, b._id)).paymentSummary;
    const res = await decide(app, admin, c._id, { decision: 'still_owed', amount: 2500 });
    expect(res.body.case).toMatchObject({ paymentApplied: null, decision: { result: 'still_owed', amount: 2500 } });
    expect((await bookingOf(worker, b._id)).paymentSummary).toEqual(before);
  });
});

describe('a person who does not write answers with the voice alone', () => {
  test('a report about behaviour: an answer without words, then the recording; the place for it stays open', async () => {
    const b = await completed();
    const c = await newCase(app, customer, b._id, { kind: 'behaviour', card: 'behaviour', claims: [claim('behaviour')] });
    expect(code(await answer(app, worker, c._id))).toEqual([400, 'CASE_EMPTY']);
    const res = await answer(app, worker, c._id, { voice: true });
    expect([res.status, res.body.case.answer]).toEqual([200, { at: expect.any(String), card: null, stance: null, text: '', claims: [], confirmed: true, recording: null }]);
    expect(res.body.case.actions.record).toEqual(['statement']);
    await rawCase(c._id, { 'answer.at': new Date(Date.now() - 2 * 3600000) }); // two hours later: with words the time would be over
    expect((await readCase(app, worker, c._id)).body.case.actions.record).toEqual(['statement']);
    expect((await adminCase(app, admin, c._id)).body.sheet.suggested).toContainEqual({ to: 'worker', code: 'what_happened' });
  });
  test('a question of the admin', async () => {
    const b = await completed();
    const c = await newCase(app, customer, b._id);
    await adminPost(app, admin, c._id, 'questions', { to: 'customer', code: 'when' });
    const q = (await readCase(app, customer, c._id)).body.case.questions[0]._id;
    const reply = (body) => post(app, customer, `/api/cases/${c._id}/questions/${q}/reply`, body);
    for (const body of [{ text: '' }, { text: '', voice: false }]) expect((await reply(body)).status).toBe(400);
    const res = await reply({ text: '', voice: true });
    expect([res.status, res.body.case.questions[0].reply, res.body.case.actions.record]).toEqual([200, { at: expect.any(String), text: '', recording: null }, ['statement', q]]);
    expect(await caseCheck(c._id)).toMatchObject({ state: 'sealed' });
  });
});

describe('the admin', () => {
  test('two admins at once: one decides, the other is told; a decision never goes over an answer that the admin has not seen', async () => {
    const b = await completed();
    const c = await newCase(app, customer, b._id);
    await threeDaysLater(c._id);
    const version = await versionOf(c._id);
    await answer(app, worker, c._id, { text: 'I came back and repaired it' });
    expect(code(await adminPatch(app, admin, c._id, 'decision', { decision: 'right', note: 'No answer came.', version }))).toEqual([409, 'CASE_CHANGED']);
    const now = await versionOf(c._id);
    const both = await Promise.all([admin, admin2].map((a, i) => adminPatch(app, a, c._id, 'decision', { decision: i ? 'right' : 'not_right', note: 'After reading both.', version: now })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await caseKeys(c._id)).filter((k) => k === 'decided')).toHaveLength(1);
  });
  test('the sheet: claims compared with the record, what the person took out, a correction by the admin, stored apart', async () => {
    const b = await acceptedBooking(app, customer, worker);
    await agreedPrice(app, customer, worker, b._id);
    const c = await newCase(app, customer, b._id, { kind: 'overcharge', card: 'asked_more', text: 'too much', claims: [claim('asked_more', 5000), claim('price', 2000)] });
    const { body } = await adminCase(app, admin, c._id);
    expect(body.record.state).toBe('sealed');
    expect(body.caseRecord).toEqual({ state: 'sealed', entries: 1, problems: [] });
    expect(body.sheet.claims.map((x) => [x.by, x.kind, x.amount, x.source, x.result, x.why])).toEqual([['customer', 'asked_more', 5000, 'person', 'no_record', 'said_outside'], ['customer', 'price', 2000, 'person', 'different', 'agreed_amount']]);
    expect(body.sheet.missing).toContain('no_answer');
    expect(body.case).toMatchObject({ canDecide: false, decisions: ['right', 'partly_right', 'not_right', 'cannot_say'], people: { customer: { name: customer.user.name }, worker: { name: worker.user.name } } });
    const fixed = await adminPatch(app, admin, c._id, 'claims', { by: 'customer', claims: [claim('asked_more', 5000), claim('extra_cost', 300)], version: await versionOf(c._id) });
    expect(fixed.status).toBe(200);
    expect(fixed.body.sheet.claims.map((x) => [x.kind, x.source])).toEqual([['asked_more', 'person'], ['extra_cost', 'admin']]);
    const stored = (await DisputeCase.findById(c._id).lean()).statement;
    expect([stored.found, stored.claims, stored.corrected].map((l) => l.map((x) => x.kind))).toEqual([['asked_more'], ['asked_more', 'price'], ['asked_more', 'extra_cost']]);
    expect((await readCase(app, customer, c._id)).body.case.statement.claims).toEqual([claim('asked_more', 5000), claim('price', 2000)]); // what he said stays what he said
    expect(code(await adminPatch(app, admin, c._id, 'claims', { by: 'worker', claims: [], version: await versionOf(c._id) }))).toEqual([409, 'CASE_NO_ANSWER']);
    expect(code(await adminPatch(app, admin, c._id, 'claims', { by: 'customer', claims: [], version: 0 }))).toEqual([409, 'CASE_CHANGED']);
  });
  test('at most three questions to one person; a ready question or own words, never both or none', async () => {
    const b = await completed();
    const c = await newCase(app, customer, b._id);
    const ask = (body) => adminPost(app, admin, c._id, 'questions', { to: 'worker', ...body });
    for (const bad of [{}, { code: 'when', text: 'also words' }, { code: 'why' }, { text: 'x'.repeat(301) }, { text: 'call 0300 1234567' }, { to: 'admin', code: 'when' }]) expect((await ask(bad)).status, JSON.stringify(bad)).toBe(400);
    for (const body of [{ code: 'when' }, { code: 'how_much' }, { text: 'Which wall was it?' }]) expect((await ask(body)).status).toBe(200);
    const fourth = await ask({ code: 'how_paid' });
    expect([...code(fourth), fourth.body.params]).toEqual([400, 'CASE_QUESTION_LIMIT', { max: 3 }]);
  });
  test('the queue: what can be decided first, then the longest waiting; filters; pages; who must act', async () => {
    const make = async (extra, body) => newCase(app, customer, (await completedBooking(app, customer, await makeWorker(app)))._id, body);
    const [first, second, third] = [await make(), await make(), await make({}, { kind: 'damage', card: 'damage', claims: [claim('damage')] })];
    await threeDaysLater(third._id);
    const list = async (query = '') => (await get(app, admin, `/api/admin/cases${query}`)).body;
    const all = await list();
    expect(all.cases.map((c) => [c.code, c.canDecide, c.mustAct])).toEqual([[third.code, true, 'admin'], [first.code, false, 'worker'], [second.code, false, 'worker']]);
    expect(all).toMatchObject({ total: 3, page: 1, counts: { open: 3, ready: 1, oldWithoutCase: 0 } });
    expect(all.cases[0]).toMatchObject({ kind: 'damage', status: 'open', openedBy: 'customer', customer: { name: customer.user.name } });
    expect((await list('?kind=damage')).cases.map((c) => c.code)).toEqual([third.code]);
    await decide(app, admin, third._id, { decision: 'cannot_say' });
    expect((await list('?status=closed')).cases.map((c) => [c.code, c.decision.result])).toEqual([[third.code, 'cannot_say']]);
    expect((await list()).total).toBe(2);
    expect((await get(app, admin, '/api/admin/cases?status=new')).status).toBe(400);
    expect((await get(app, customer, '/api/admin/cases')).status).toBe(403);
  });
  test('earlier decisions: only decisions against a person in the last 12 months, by kind, for the admin only', async () => {
    const w = await makeWorker(app);
    const against = async (decision, body) => { const c = await newCase(app, customer, (await completedBooking(app, customer, w))._id, body); await threeDaysLater(c._id); await decide(app, admin, c._id, { decision }); return c; };
    const old = await against('right');
    await DisputeCase.updateOne({ _id: old._id }, { $set: { closedAt: new Date(Date.now() - 366 * 24 * 3600000) } });
    await against('right');
    await against('not_right'); // counts against nobody
    const c = await newCase(app, customer, (await completedBooking(app, customer, w))._id);
    const { body } = await adminCase(app, admin, c._id);
    expect(body.earlier).toEqual({ customer: { total: 0, kinds: {} }, worker: { total: 1, kinds: { quality: 1 } } });
    for (const who of [customer, w]) expect(JSON.stringify((await readCase(app, who, c._id)).body)).not.toMatch(/earlier|sheet|result|found|missing|suggested/);
  });
});

describe('what was understood', () => {
  test('nothing is stored; the card is always a claim; the same checks as when sending', async () => {
    const b = await completed();
    const ask = (who, body) => post(app, who, '/api/cases/understand', { bookingId: b._id, kind: 'quality', card: 'bad_quality', text: '', ...body });
    expect((await ask(customer)).body).toEqual({ claims: [{ kind: 'bad_quality', amount: null, who: null, words: [], source: 'card' }] });
    expect((await ask(customer, { card: null })).body).toEqual({ claims: [] });
    expect(code(await ask(customer, { card: 'paid' }))).toEqual([400, 'CASE_CARD_INVALID']);
    expect(code(await ask(customer, { text: 'mail me a@b.com' }))).toEqual([400, 'TEXT_HAS_CONTACT_INFO']);
    expect(code(await ask(stranger))).toEqual([404, 'BOOKING_NOT_FOUND']);
    expect((await ask(admin)).status).toBe(403);
    expect([await DisputeCase.countDocuments(), await AuditLog.countDocuments({ action: /^case/ })]).toEqual([0, 0]);
  });
});

describe('a seal or a notification that fails never stops a step', () => {
  test('the step is saved and answered; the check says "incomplete"', async () => {
    const b = await completed();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const spy = vi.spyOn(CaseEntry, 'create').mockRejectedValue(new Error('disk full'));
    vi.spyOn(Notification, 'create').mockRejectedValue(new Error('no'));
    const c = await newCase(app, customer, b._id, { text: 'Secret kitchen words' });
    expect((await answer(app, worker, c._id, { text: 'x' })).status).toBe(200);
    expect(console.error.mock.calls.flat().join(' ')).not.toContain('Secret kitchen words');
    spy.mockRestore();
    expect((await decide(app, admin, c._id, { decision: 'right' })).status).toBe(200);
    expect(await caseCheck(c._id)).toMatchObject({ state: 'incomplete', problems: [{ code: 'step_not_recorded', key: 'opened' }, { code: 'step_not_recorded', key: 'answer' }] });
  });
});
