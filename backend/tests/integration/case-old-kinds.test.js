// Module 9: the three old kinds of dispute get a case. The old routes keep their request, answer and rules (their old tests are unchanged),
// and a problem with the case never stops the dispute. Synthetic accounts, in-memory MongoDB.
import { describe, test, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import AuditLog from '../../models/AuditLog.js';
import Booking from '../../models/Booking.js';
import DisputeCase from '../../models/DisputeCase.js';
import Notification from '../../models/Notification.js';
import { createApp } from '../../app.js';
import { startTestDb, stopTestDb } from '../helpers/testDb.js';
import { acceptedBooking, act, makeAdmin, makeCustomer, makeWorker, shiftBooking } from '../helpers/module4.js';
import { api } from '../helpers/api.js';
import { checkOf, get, post } from '../helpers/module8.js';
import { adminCase, adminPost, answer, caseCheck, caseKeys, claim, decide, readCase } from '../helpers/module9.js';

let app;
let admin;
let worker;
let customer;
beforeAll(async () => {
  await startTestDb();
  app = createApp();
  [admin, worker, customer] = [await makeAdmin(app), await makeWorker(app), await makeCustomer(app)];
}, 120000);
afterAll(stopTestDb);
beforeEach(async () => { for (const M of [AuditLog, Booking, DisputeCase, Notification]) await M.collection.deleteMany({}); });
afterEach(() => vi.restoreAllMocks());

const code = (res) => [res.status, res.body.code];
const oldDecision = (id, decision) => api(app, admin.cookie).patch(`/api/admin/bookings/${id}/dispute`).send({ decision, note: 'After hearing both sides.' });
async function contested(note = 'Only half is done') {
  const b = await acceptedBooking(app, customer, worker);
  await act(app, worker, b._id, 'confirm-done');
  const res = await act(app, customer, b._id, 'contest-done', { reasonCode: 'work_not_done', note });
  expect(res.status).toBe(200);
  return res.body.booking;
}
const caseOf = (id) => DisputeCase.findOne({ booking: id }).lean();

test('"This work was not done": a case with the note as words; the other person answers, the admin asks and decides through the old route', async () => {
  const b = await contested();
  expect(b.cases).toEqual([expect.objectContaining({ kind: 'completion_contested', status: 'open', openedBy: 'customer', needsMe: false })]);
  const c = await caseOf(b._id);
  expect(c).toMatchObject({ fromDispute: true, key: 'completion_contested', statement: { card: 'not_finished', text: 'Only half is done', confirmed: false }, paymentApplied: null });
  expect(c.statement.claims.map((x) => x.kind)).toContain('not_finished');
  expect(c.statement.claims).toEqual(c.statement.found);
  expect(await Notification.countDocuments({ type: /^case_/ })).toBe(0); // "dispute_opened" was sent already

  expect((await readCase(app, worker, c._id)).body.case).toMatchObject({ fromDispute: true, statement: { text: 'Only half is done', confirmed: false }, actions: { answer: true } }); // the page says that nobody has checked the sentences
  expect((await readCase(app, customer, c._id)).body.case.actions.withdraw).toBe(false); // the old kinds: as today
  expect(code(await post(app, customer, `/api/cases/${c._id}/withdraw`, {}))).toEqual([400, 'CASE_NOT_ALLOWED']);
  expect((await answer(app, worker, c._id, { stance: 'disagree', card: 'finished', text: 'It is all done', claims: [claim('finished')] })).status).toBe(200);
  const { body } = await adminCase(app, admin, c._id);
  expect(body.case).toMatchObject({ canDecide: true, mustAct: 'admin', decisions: expect.arrayContaining(['not_done_worker_fault']) });
  expect(body.sheet.summary).toContainEqual({ type: 'differ', claims: [expect.objectContaining({ kind: 'not_finished' }), expect.objectContaining({ kind: 'finished' })] });
  expect((await adminPost(app, admin, c._id, 'questions', { to: 'worker', code: 'when' })).status).toBe(200);
  for (const decision of ['right', 'cannot_say']) expect(code(await decide(app, admin, c._id, { decision }))).toEqual([409, 'CASE_USE_DISPUTE']);

  expect((await oldDecision(b._id, 'not_done_worker_fault')).status).toBe(200);
  const closed = await caseOf(b._id);
  expect(closed).toMatchObject({ status: 'decided', decision: { result: 'not_done_worker_fault', note: 'After hearing both sides.' } });
  expect(String(closed.countedAgainst)).toBe(worker.user._id);
  expect(await caseKeys(c._id)).toEqual(['opened', 'answer', expect.stringMatching(/^question:/), 'decided']);
  expect(await caseCheck(c._id)).toMatchObject({ state: 'sealed' });
  expect(await checkOf(b._id)).toMatchObject({ state: 'sealed' });
  expect((await get(app, customer, `/api/bookings/${b._id}`)).body.booking.cases[0]).toMatchObject({ status: 'decided', decision: { result: 'not_done_worker_fault' } });
  expect(await Notification.countDocuments({ type: 'case_decided' })).toBe(0);
});
test('decided at once, as today: without an answer and before the three days', async () => {
  const b = await contested();
  expect((await oldDecision(b._id, 'work_done')).status).toBe(200);
  expect(await caseOf(b._id)).toMatchObject({ status: 'decided', answer: null, countedAgainst: null });
});
test('a no-show and a cancellation: the right card or none; who opened it', async () => {
  const b = await acceptedBooking(app, customer, worker);
  await shiftBooking(b._id, 24 * 4);
  expect((await act(app, customer, b._id, 'no-show')).status).toBe(200);
  expect((await act(app, worker, b._id, 'no-show/respond', { answer: 'dispute', note: 'I rang the bell' })).status).toBe(200);
  expect(await caseOf(b._id)).toMatchObject({ kind: 'no_show_contested', openedBy: 'worker', statement: { card: 'came', text: 'I rang the bell' } });
  worker = await makeWorker(app);
  const b2 = await acceptedBooking(app, customer, worker);
  await shiftBooking(b2._id, 12); // less than 24 hours before the start, at any hour of the day
  expect((await act(app, worker, b2._id, 'cancel', { reason: 'emergency' })).status).toBe(200);
  const res = await act(app, worker, b2._id, 'dispute', { reasonCode: 'not_my_fault', note: 'He asked me to cancel' });
  expect([res.status, res.body.code]).toEqual([200, undefined]);
  expect(await caseOf(b2._id)).toMatchObject({ kind: 'cancellation_fault', openedBy: 'worker', statement: { card: null, text: 'He asked me to cancel' } });
});
describe('a problem with the case never stops the dispute', () => {
  test('opening', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(DisputeCase, 'create').mockRejectedValue(new Error('no space for Only half is done'));
    const b = await contested();
    expect(b.dispute).toMatchObject({ status: 'open', note: 'Only half is done' });
    expect(b.cases).toEqual([]);
    expect(error.mock.calls.flat().join(' ')).not.toContain('Only half');
    vi.restoreAllMocks();
    expect((await get(app, admin, '/api/admin/cases')).body.counts).toEqual({ open: 0, ready: 0, oldWithoutCase: 1 });
    expect((await oldDecision(b._id, 'work_done')).status).toBe(200); // nothing to close
    expect((await get(app, admin, '/api/admin/cases')).body.counts.oldWithoutCase).toBe(0);
  });
  test('deciding', async () => {
    const b = await contested();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(DisputeCase, 'findOneAndUpdate').mockImplementation(() => { throw new Error('no connection'); });
    const res = await oldDecision(b._id, 'work_done');
    expect([res.status, res.body.booking.dispute.status]).toEqual([200, 'decided']);
    const c = await caseOf(b._id);
    expect(c.status).toBe('open');
    vi.restoreAllMocks();
    // the queue says that it is not finished; it cannot be decided a second time; "apply" closes the case with the same decision
    expect((await get(app, admin, '/api/admin/cases')).body.cases).toEqual([expect.objectContaining({ code: c.code, unfinished: true, canDecide: false })]);
    expect((await adminCase(app, admin, c._id)).body.case).toMatchObject({ unfinished: true, canDecide: false });
    const repaired = await adminPost(app, admin, c._id, 'apply', {});
    expect([repaired.status, repaired.body.case]).toEqual([200, expect.objectContaining({ status: 'decided', unfinished: false, decision: expect.objectContaining({ result: 'work_done', note: 'After hearing both sides.' }) })]);
    expect(await caseCheck(c._id)).toMatchObject({ state: 'sealed', problems: [] });
    expect((await adminPost(app, admin, c._id, 'apply', {})).status).toBe(200);
    expect(await caseKeys(c._id)).toEqual(['opened', 'decided']);
  });
  test('"apply" on a case whose dispute is still open changes nothing', async () => {
    const b = await contested();
    const c = await caseOf(b._id);
    expect((await adminPost(app, admin, c._id, 'apply', {})).body.case).toMatchObject({ status: 'open', unfinished: false });
  });
});
