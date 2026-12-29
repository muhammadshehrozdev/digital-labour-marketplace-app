// Module 10: arrivals over HTTP, first part: the way with and without a code, the customer's answer, and who and what is refused.
// The second part is visits-cases.test.js.
import { randomUUID } from 'node:crypto';
import { describe, test, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import AuditLog from '../../models/AuditLog.js';
import Booking from '../../models/Booking.js';
import JobVisit from '../../models/JobVisit.js';
import Notification from '../../models/Notification.js';
import User from '../../models/User.js';
import VisitEntry from '../../models/VisitEntry.js';
import WorkRecordEntry from '../../models/WorkRecordEntry.js';
import { createApp } from '../../app.js';
import { startTestDb, stopTestDb } from '../helpers/testDb.js';
import { api } from '../helpers/api.js';
import { makeAdmin, makeCustomer, makeWorker } from '../helpers/module4.js';
import { checkOf, get, post } from '../helpers/module8.js';
import { FAR, HOME, NEAR, ROUGH, answerArrival, bookingFor, checkIn, codeFor, dayOf, endDay, login, newArrivalCode, planned, savePlace, sendList, travel, visitCheck, visitKeys, visitOf, when, wrong } from '../helpers/module10.js';

let app; let admin; let worker; let other; let customer; let stranger;
beforeAll(async () => {
  await startTestDb();
  app = createApp();
  [admin, worker, other, customer, stranger] = [await makeAdmin(app), await makeWorker(app), await makeWorker(app, { name: 'Other Worker (synthetic)' }), await makeCustomer(app), await makeCustomer(app, { name: 'Other Person (synthetic)' })];
  admin.user = await User.findOne({ role: 'admin' }).lean();
}, 120000);
afterAll(async () => { vi.useRealTimers(); await stopTestDb(); });
beforeEach(async () => { for (const M of [AuditLog, Booking, JobVisit, Notification, VisitEntry, WorkRecordEntry]) await M.collection.deleteMany({}); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const code = (res) => [res.status, res.body.code];
const go = (n, time) => { travel(n, time); login(worker, other, customer, stranger, admin); };
const press = (who, id, what) => post(app, who, `/api/bookings/${id}/${what}`);
const notesOf = async (who) => (await Notification.find({ user: who.user._id }).sort({ createdAt: 1, _id: 1 }).lean()).map((n) => [n.type, n.params.reasonCode]).filter(([t]) => ['worker_arrived', 'arrival_answered'].includes(t));
const copy = async (id) => (await Booking.findById(id).lean()).checkIn;

describe('the whole way with a code', () => {
  test('code, a wrong try, the right one, the safety list, the end of the day, the next day, "Work done"; every step is sealed', async () => {
    const b = await planned(app, customer, worker);
    let mine = await bookingFor(app, worker, b._id);
    expect(mine.actions).toEqual(['cancel']); // no "Work done" yet
    expect(mine.visit).toEqual({ needsCheckIn: true, lastDay: null, days: [], codeTriesLeft: 5, codeLocked: false, placeSaved: false });
    expect(mine.visitActions).toEqual(['arrive', 'report']);
    expect(mine.safetyItems).toEqual(['power_off', 'power_tested', 'ladder', 'ladder_wires']);
    expect(code(await press(worker, b._id, 'confirm-done'))).toEqual([400, 'CHECK_IN_REQUIRED']);
    const early = await bookingFor(app, customer, b._id);
    expect(early.visit).toEqual({ needsCheckIn: true, lastDay: null, code: expect.stringMatching(/^\d{4}$/), codeLocked: false, placeSaved: false, question: null, days: [] });
    expect((await visitOf(b._id)).codeShownAt).toBeNull(); // before the planned day it does not count as shown

    go(1, '09:05');
    const c = await codeFor(app, customer, b._id);
    expect((await visitOf(b._id)).codeShownAt).toEqual(when(1, '09:05'));
    const bad = await checkIn(app, worker, b._id, { code: wrong(c) });
    expect([bad.status, bad.body.code, bad.body.params]).toEqual([400, 'CODE_WRONG', { n: 4 }]);
    const good = await checkIn(app, worker, b._id, { code: c.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]) }); // on an Urdu keyboard
    expect(good.status).toBe(200);
    expect(good.body.arrival).toEqual({ day: dayOf(1), proof: 'code', place: null, codeDidNotFit: false });
    mine = good.body.booking;
    expect(mine.visit).toEqual({
      needsCheckIn: false, lastDay: dayOf(1), codeTriesLeft: 5, codeLocked: false, placeSaved: false,
      days: [{ day: dayOf(1), at: when(1, '09:05').toISOString(), pressedAt: when(1, '09:05').toISOString(), late: false, by: 'worker', proof: 'code', provenAt: null, open: true, end: null, place: null, customerSays: null, checklist: null }],
    });
    expect(mine.actions).toEqual(['cancel', 'confirm_done']);
    expect(mine.visitActions).toEqual(['add_place', 'end_day', 'checklist', 'report']);
    expect(await copy(b._id)).toEqual({ required: true, firstAt: when(1, '09:05'), lastDay: dayOf(1), provenDay: dayOf(1) });
    const hers = await bookingFor(app, customer, b._id);
    expect(hers.visit.code).toBeNull(); // today it was used
    expect(hers.visitActions).toEqual(['place', 'report']);
    expect((await visitOf(b._id)).code).toMatch(/^\d{4}$/);

    const list = await sendList(app, worker, b._id, [{ item: 'power_off', answer: 'done' }, { item: 'ladder', answer: 'not_possible' }]);
    expect(list.body.booking.visit.days[0].checklist.answers).toEqual([{ item: 'power_off', answer: 'done' }, { item: 'ladder', answer: 'not_possible' }]);
    expect((await sendList(app, worker, b._id, [{ item: 'ladder', answer: 'not_possible' }, { item: 'power_off', answer: 'done' }])).status).toBe(200); // the same again
    expect((await sendList(app, worker, b._id, [{ item: 'power_off', answer: 'done' }])).status).toBe(200);
    expect(code(await sendList(app, worker, b._id, [{ item: 'gas', answer: 'done' }]))).toEqual([400, 'CHECKLIST_INVALID']);

    go(1, '12:00');
    expect(code(await press(customer, b._id, 'no-show'))).toEqual([400, 'NO_SHOW_ARRIVED']);
    expect((await press(customer, b._id, 'no-show')).body.params).toEqual({ date: dayOf(1) });
    expect((await bookingFor(app, customer, b._id)).actions).not.toContain('report_no_show');
    go(1, '17:30');
    const ended = await endDay(app, worker, b._id);
    expect(ended.body.booking.visit.days[0]).toMatchObject({ open: false, end: { at: when(1, '17:30').toISOString(), how: 'pressed', late: false } });
    expect(ended.body.booking.visitActions).toEqual(['add_place', 'checklist', 'report']);

    go(2, '09:10');
    const second = await codeFor(app, customer, b._id);
    expect(code(await checkIn(app, worker, b._id, { code: second === c ? wrong(c) : c }))).toEqual([400, 'CODE_WRONG']); // the code of yesterday
    expect((await checkIn(app, worker, b._id, { code: second })).body.arrival).toMatchObject({ day: dayOf(2), proof: 'code' });
    go(2, '15:00');
    const done = await press(worker, b._id, 'confirm-done');
    expect(done.body.booking.visit.days[1].end).toMatchObject({ how: 'work_done', at: when(2, '15:00').toISOString() });
    await press(customer, b._id, 'confirm-done');
    expect((await bookingFor(app, worker, b._id)).status).toBe('completed');

    expect(await visitKeys(b.code)).toEqual([`arrived:${dayOf(1)}`, `checklist:${dayOf(1)}`, `checklist:${dayOf(1)}:2`, `ended:${dayOf(1)}`, `arrived:${dayOf(2)}`, `ended:${dayOf(2)}`]);
    expect(await visitCheck(b._id)).toEqual({ state: 'sealed', problems: [], waiting: [], count: 6 });
    expect((await checkOf(b._id)).state).toBe('sealed'); // the work record of Module 8 is as it was
    expect(await notesOf(customer)).toEqual([['worker_arrived', 'confirmed'], ['worker_arrived', 'confirmed']]);
    const line = (await bookingFor(app, worker, b._id)).timeline.map((h) => h.reason).filter((r) => ['arrived', 'day_ended'].includes(r));
    expect(line).toEqual(['arrived', 'day_ended', 'arrived']);
  });

  test('lists have needsCheckIn and lastDay only; the code is in no list', async () => {
    const b = await planned(app, customer, worker);
    for (const who of [worker, customer]) expect((await get(app, who, '/api/bookings/mine')).body.bookings[0].visit).toEqual({ needsCheckIn: true, lastDay: null });
    go(1, '09:00');
    await checkIn(app, worker, b._id);
    expect((await get(app, worker, '/api/bookings/mine')).body.bookings[0].visit).toEqual({ needsCheckIn: false, lastDay: dayOf(1) });
  });
});

describe('without a code', () => {
  const placed = async (reading, saved = HOME) => {
    const b = await planned(app, customer, worker);
    if (saved) expect((await savePlace(app, customer, b._id, saved)).status).toBe(200);
    go(1, '09:00');
    return { b, res: await checkIn(app, worker, b._id, { noCode: 'nobody_home', ...(reading ? { reading } : {}) }) };
  };
  test.each([
    ['near', NEAR, HOME, 'place', 'near'], ['far', FAR, HOME, 'word', 'far'], ['cannot tell', ROUGH, HOME, 'word', 'unclear'], ['no saved place', NEAR, null, 'word', 'no_saved_place'], ['not asked', null, HOME, 'word', null],
  ])('%s: saved, never confirmed, and "Work done" is possible', async (_, reading, saved, proof, place) => {
    const { b, res } = await placed(reading, saved);
    expect(res.body.arrival).toEqual({ day: dayOf(1), proof, place, codeDidNotFit: false });
    expect((await copy(b._id)).provenDay).toBeNull();
    expect(res.body.booking.actions).toContain('confirm_done');
    const hers = await bookingFor(app, customer, b._id);
    expect(hers.visit.question).toBe(dayOf(1));
    expect(JSON.stringify(hers.visit)).not.toMatch(/far|unclear|no_saved_place|nobody_home/); // a weak signal is not hers to see
    go(1, '11:30');
    expect((await press(customer, b._id, 'no-show')).status).toBe(200); // it does not protect
  });
  test('the phone cannot say where it is, or the worker says no: the arrival counts all the same', async () => {
    for (const [readingProblem, place] of [['denied', 'no_reading'], ['failed', 'no_reading'], ['skipped', null]]) {
      const b = await planned(app, customer, worker);
      go(1, '09:00');
      expect((await checkIn(app, worker, b._id, { noCode: 'phone_off', readingProblem })).body.arrival).toMatchObject({ proof: 'word', place });
      await Booking.collection.deleteMany({});
    }
  });
  test('the customer says Yes: confirmed, sealed, the worker is told; a Yes never becomes a No', async () => {
    const { b } = await placed(null);
    go(1, '09:20');
    const yes = await answerArrival(app, customer, b._id, true);
    expect(yes.body.booking.visit.days[0]).toMatchObject({ proof: 'customer', at: when(1, '09:00').toISOString(), provenAt: when(1, '09:20').toISOString(), customerSays: { here: true } });
    expect((await copy(b._id)).provenDay).toBe(dayOf(1));
    expect(code(await answerArrival(app, customer, b._id, false))).toEqual([400, 'ARRIVAL_NOT_NOW']);
    expect(code(await checkIn(app, worker, b._id, { code: '1234' }))).toEqual([409, 'ARRIVED_ALREADY']);
    expect(await notesOf(worker)).toEqual([['arrival_answered', 'yes']]);
    expect(await visitKeys(b.code)).toEqual([`arrived:${dayOf(1)}`, `confirmed:${dayOf(1)}`]);
    expect((await visitCheck(b._id)).state).toBe('sealed');
  });
  test('the customer says No: nothing changes, the worker is told; then Yes is still possible, and both answers stay', async () => {
    const { b } = await placed(null);
    const no = await answerArrival(app, customer, b._id, false);
    expect(no.body.booking.visit).toMatchObject({ question: null, days: [{ proof: 'word', customerSays: { here: false } }] });
    expect(no.body.booking.visitActions).toContain('say_arrived');
    await answerArrival(app, customer, b._id, false); // twice
    expect(await copy(b._id)).toMatchObject({ lastDay: dayOf(1), provenDay: null });
    go(1, '10:00');
    await answerArrival(app, customer, b._id, true);
    expect(await notesOf(worker)).toEqual([['arrival_answered', 'no'], ['arrival_answered', 'yes']]);
    const a = (await get(app, admin, `/api/admin/bookings/${b._id}`)).body.booking.visit.days[0];
    expect(a).toMatchObject({ noCode: 'nobody_home', provenBy: 'customer', customerSays: { here: true, at: when(1, '10:00').toISOString(), noAt: when(1, '09:00').toISOString() } });
    expect(await visitKeys(b.code)).toEqual([`arrived:${dayOf(1)}`, `denied:${dayOf(1)}`, `confirmed:${dayOf(1)}`]);
    expect((await visitCheck(b._id)).state).toBe('sealed');
  });
  test('the worker writes the code later on the same day', async () => {
    const { b } = await placed(NEAR);
    go(1, '11:00');
    const c = await codeFor(app, customer, b._id);
    const res = await checkIn(app, worker, b._id, { code: c });
    expect(res.body.arrival).toEqual({ day: dayOf(1), proof: 'code', place: 'near', codeDidNotFit: false });
    expect(res.body.booking.visit.days[0]).toMatchObject({ at: when(1, '09:00').toISOString(), provenAt: when(1, '11:00').toISOString() });
    expect(await copy(b._id)).toMatchObject({ provenDay: dayOf(1) });
    expect((await visitCheck(b._id)).state).toBe('sealed');
    expect(code(await press(customer, b._id, 'no-show'))).toEqual([400, 'NO_SHOW_ARRIVED']);
  });
  test('the place of the phone can be added after the code, one look a day', async () => {
    const b = await planned(app, customer, worker);
    await savePlace(app, customer, b._id, HOME);
    go(1, '09:00');
    await checkIn(app, worker, b._id, { code: await codeFor(app, customer, b._id) });
    go(1, '09:01');
    const clientId = randomUUID();
    const res = await checkIn(app, worker, b._id, { clientId, reading: NEAR });
    expect(res.body.arrival).toEqual({ day: dayOf(1), proof: 'code', place: 'near', codeDidNotFit: false });
    expect((await checkIn(app, worker, b._id, { clientId, reading: FAR })).body.arrival.place).toBe('near'); // the same press again looks at nothing
    expect(code(await checkIn(app, worker, b._id, { reading: FAR }))).toEqual([400, 'PLACE_NOT_NOW']);
    expect((await visitCheck(b._id))).toMatchObject({ state: 'sealed', count: 2 });
  });
});

describe('the customer without a press of the worker', () => {
  test('"The worker has arrived" from the planned day on; it confirms, and the worker can end the day', async () => {
    const b = await planned(app, customer, worker);
    expect(code(await answerArrival(app, customer, b._id, true))).toEqual([400, 'ARRIVAL_TOO_EARLY']);
    go(1, '10:00');
    const res = await answerArrival(app, customer, b._id, true);
    expect(res.body.booking.visit.days[0]).toMatchObject({ by: 'customer', proof: 'customer', open: true });
    expect(await copy(b._id)).toEqual({ required: true, firstAt: when(1, '10:00'), lastDay: dayOf(1), provenDay: dayOf(1) });
    expect((await endDay(app, worker, b._id)).status).toBe(200);
    expect(code(await checkIn(app, worker, b._id))).toEqual([409, 'ARRIVED_ALREADY']);
    expect((await visitCheck(b._id)).state).toBe('sealed');
  });
  test('"Work done" of the customer first: the worker needs no arrival any more, and cannot make one up', async () => {
    const b = await planned(app, customer, worker);
    go(1, '18:00');
    expect((await press(customer, b._id, 'confirm-done')).status).toBe(200);
    expect(code(await checkIn(app, worker, b._id))).toEqual([400, 'ARRIVE_NOT_NOW']);
    expect((await press(worker, b._id, 'confirm-done')).body.booking.status).toBe('completed');
  });
});

describe('who and what is refused', () => {
  test('another worker, another customer and an admin', async () => {
    const b = await planned(app, customer, worker);
    login(other, stranger, admin);
    const c = await codeFor(app, customer, b._id);
    expect(code(await checkIn(app, other, b._id, { code: c }))).toEqual([404, 'BOOKING_NOT_FOUND']);
    expect(code(await answerArrival(app, stranger, b._id, true))).toEqual([404, 'BOOKING_NOT_FOUND']);
    expect((await checkIn(app, customer, b._id, { code: c })).status).toBe(403); // the customer cannot arrive as the worker
    expect((await answerArrival(app, worker, b._id, true)).status).toBe(403); // the worker cannot confirm himself
    for (const what of ['check-in', 'arrival', 'arrival-code', 'work-place']) expect((await post(app, admin, `/api/bookings/${b._id}/${what}`, {})).status).toBe(403);
    expect((await post(app, null, `/api/bookings/${b._id}/check-in`, {})).status).toBe(401);
  });
  test('the code of another booking', async () => {
    const [b, b2] = [await planned(app, customer, worker), await planned(app, stranger, other)];
    const [c, c2] = [await codeFor(app, customer, b._id), await codeFor(app, stranger, b2._id)];
    if (c !== c2) expect(code(await checkIn(app, worker, b._id, { code: c2 }))).toEqual([400, 'CODE_WRONG']);
  });
  test.each([
    ['proof', { noCode: 'other', proof: 'code' }], ['near', { noCode: 'other', near: true }], ['a day', { noCode: 'other', day: '2027-01-01' }], ['place', { noCode: 'other', place: 'near' }],
    ['the reason of the server', { noCode: 'code_did_not_fit' }], ['code and reason', { code: '1234', noCode: 'other' }], ['three digits', { code: '123' }], ['letters', { code: '12a4' }],
    ['a number', { code: 1234 }], ['one time only', { noCode: 'other', pressedAt: '2027-01-01T09:00:00Z' }], ['reading and problem', { noCode: 'other', reading: HOME, readingProblem: 'denied' }],
    ['a place that is none', { noCode: 'other', reading: { lat: 91.234567, lon: 7, radius: 1 } }], ['more in the reading', { noCode: 'other', reading: { ...HOME, speed: 3 } }], ['no clientId', { clientId: undefined, noCode: 'other' }],
  ])('a changed page that sends %s: 400, and no value comes back', async (_, body) => {
    const b = await planned(app, customer, worker);
    const res = await checkIn(app, worker, b._id, body);
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/91\.2|33\.68|73\.04/);
    expect((await visitOf(b._id)).days).toEqual([]);
  });
  test('nothing at all: 400', async () => {
    const b = await planned(app, customer, worker);
    expect(code(await post(app, worker, `/api/bookings/${b._id}/check-in`, { clientId: randomUUID() }))).toEqual([400, 'ARRIVE_EMPTY']);
  });
  test('five wrong tries lock the code; without it he can go on; "Make a new code" opens it, five times a day (case g)', async () => {
    const b = await planned(app, customer, worker);
    go(1, '09:00');
    const first = await codeFor(app, customer, b._id);
    const answers = [];
    for (let i = 0; i < 6; i += 1) answers.push((await checkIn(app, worker, b._id, { code: wrong(first) })).body);
    expect(answers.map((a) => a.code)).toEqual(['CODE_WRONG', 'CODE_WRONG', 'CODE_WRONG', 'CODE_WRONG', 'CODE_LOCKED', 'CODE_LOCKED']);
    expect(code(await checkIn(app, worker, b._id, { code: first }))).toEqual([409, 'CODE_LOCKED']); // also the right one
    expect((await bookingFor(app, customer, b._id)).visit.codeLocked).toBe(true);
    expect((await bookingFor(app, worker, b._id)).visit).toMatchObject({ codeLocked: true, codeTriesLeft: 0 });
    expect((await checkIn(app, worker, b._id, { noCode: 'refuses' })).status).toBe(200); // never locked out

    const made = [];
    for (let i = 0; i < 5; i += 1) made.push((await newArrivalCode(app, customer, b._id)).body.booking.visit.code);
    expect(new Set([first, made[0]]).size).toBe(2);
    expect(code(await newArrivalCode(app, customer, b._id))).toEqual([400, 'CODE_LIMIT']);
    expect((await checkIn(app, worker, b._id, { code: made[4] })).body.arrival.proof).toBe('code'); // his page is still open
  });
});
