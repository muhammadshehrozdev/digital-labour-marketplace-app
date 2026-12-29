// Module 10: arrivals over HTTP, second part: many requests at once, what people really meet (cases a to j of the batch file), the saved place,
// failures in between, the sealed record, and bookings from before Module 10. The first part is visits.test.js.
import { randomUUID } from 'node:crypto';
import { describe, test, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import AuditLog from '../../models/AuditLog.js';
import Booking from '../../models/Booking.js';
import JobVisit from '../../models/JobVisit.js';
import Notification from '../../models/Notification.js';
import User from '../../models/User.js';
import VisitEntry from '../../models/VisitEntry.js';
import WorkRecordEntry from '../../models/WorkRecordEntry.js';
import * as codes from '../../services/visits/code.js';
import { createApp } from '../../app.js';
import { sweepBookings } from '../../services/booking/sweep.js';
import { deleteOldPlaces } from '../../services/visits/forget.js';
import { startTestDb, stopTestDb } from '../helpers/testDb.js';
import { api } from '../helpers/api.js';
import { makeAdmin, makeCustomer, makeWorker } from '../helpers/module4.js';
import { get, post } from '../helpers/module8.js';
import { FAR, HOME, NEAR, bookingFor, checkIn, codeFor, dayOf, deletePlace, endDay, login, newArrivalCode, planned, rawVisit, savePlace, travel, visitCheck, visitKeys, visitOf, when, wrong } from '../helpers/module10.js';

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

describe('at the same moment', () => {
  test('a hundred codes at once: at most five are compared', async () => {
    const b = await planned(app, customer, worker);
    const c = Number(await codeFor(app, customer, b._id));
    const compare = vi.spyOn(codes, 'sameCode');
    const list = Array.from({ length: 100 }, (_, i) => String((c + 1 + i) % 10000).padStart(4, '0'));
    const res = await Promise.all(list.map((x) => checkIn(app, worker, b._id, { code: x })));
    const count = (x) => res.filter((r) => r.body.code === x).length;
    expect([count('CODE_WRONG'), count('CODE_LOCKED')]).toEqual([4, 96]); // the fifth wrong one is told "locked"
    expect((await visitOf(b._id)).codeTries).toBe(5);
    compare.mockRestore();
  });
  test('two arrivals: one', async () => {
    const b = await planned(app, customer, worker);
    const res = await Promise.all([1, 2, 3].map(() => checkIn(app, worker, b._id)));
    expect(res.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect((await visitOf(b._id)).days).toHaveLength(1);
    expect((await visitCheck(b._id)).state).toBe('sealed');
  });
  test('the same press three times, also at once: one arrival, three good answers', async () => {
    const b = await planned(app, customer, worker);
    const body = { clientId: randomUUID(), code: await codeFor(app, customer, b._id) };
    const res = await Promise.all([1, 2, 3].map(() => checkIn(app, worker, b._id, body)));
    expect(res.map((r) => [r.status, r.body.arrival?.proof])).toEqual(Array(3).fill([200, 'code']));
    expect((await checkIn(app, worker, b._id, body)).body.arrival.proof).toBe('code');
    const end = { clientId: randomUUID() };
    expect((await Promise.all([1, 2].map(() => endDay(app, worker, b._id, end)))).map((r) => r.status)).toEqual([200, 200]);
    expect(await visitKeys(b.code)).toHaveLength(2);
    expect(await notesOf(customer)).toHaveLength(1);
  });
  test('a code and "Worker did not come": whoever is second hears it; never a report over a confirmed arrival that was there', async () => {
    for (let i = 0; i < 6; i += 1) {
      const b = await planned(app, customer, worker);
      go(1, '11:30');
      const c = await codeFor(app, customer, b._id);
      const [arrived, report] = await Promise.all([checkIn(app, worker, b._id, { code: c }), press(customer, b._id, 'no-show')]);
      expect(arrived.status).toBe(200); // the right code always counts, also after a report
      const now = await Booking.findById(b._id).lean();
      expect(now.checkIn.provenDay).toBe(dayOf(1));
      expect(Boolean(now.noShow.reportedAt)).toBe(report.status === 200);
      if (report.status !== 200) expect(['NO_SHOW_ARRIVED', 'BOOKING_CHANGED']).toContain(report.body.code);
      await Booking.collection.deleteMany({});
    }
  });
  test('two pages of the customer that open at once make one visit; a missing one is made again', async () => {
    const b = await planned(app, customer, worker);
    await JobVisit.collection.deleteMany({});
    const views = await Promise.all([1, 2, 3, 4].map(() => bookingFor(app, customer, b._id)));
    expect(new Set(views.map((v) => v.visit.code)).size).toBe(1);
    expect(await JobVisit.countDocuments()).toBe(1);
  });
});

describe('what people meet', () => {
  test('(a) he forgot, and presses at the end of the work: possible, with the time of now', async () => {
    const b = await planned(app, customer, worker);
    go(1, '17:00');
    expect((await checkIn(app, worker, b._id)).body.booking.visit.days[0].at).toBe(when(1, '17:00').toISOString());
    expect((await press(worker, b._id, 'confirm-done')).status).toBe(200);
  });
  test('(c) he comes a day earlier, because they agreed so by phone: it counts for "Work done", not against "did not come"', async () => {
    const b = await planned(app, customer, worker);
    go(0, '15:00');
    await checkIn(app, worker, b._id, { code: await codeFor(app, customer, b._id) });
    expect(await copy(b._id)).toMatchObject({ provenDay: dayOf(0) });
    await endDay(app, worker, b._id);
    go(1, '12:00');
    expect((await press(customer, b._id, 'no-show')).status).toBe(200);
  });
  test('(d) four hours without internet, she has already reported him: only the right code counts; the report stays, the admin sees both', async () => {
    const b = await planned(app, customer, worker);
    go(1, '10:45');
    const c = await codeFor(app, customer, b._id); // she looks at her page: the code was shown on the planned day
    expect((await visitOf(b._id)).codeShownAt).toEqual(when(1, '10:45'));
    go(1, '11:30');
    await press(customer, b._id, 'no-show');
    go(1, '13:05');
    const waited = { pressedAt: when(1, '09:05').toISOString(), sentAt: when(1, '13:05').toISOString() };
    expect(code(await checkIn(app, worker, b._id, waited))).toEqual([400, 'ARRIVE_ONLY_CODE']);
    const res = await checkIn(app, worker, b._id, { code: c, ...waited });
    expect(res.body.arrival.proof).toBe('code');
    expect(res.body.booking).toMatchObject({ noShow: { reportedAt: when(1, '11:30').toISOString() }, visit: { days: [{ at: when(1, '13:05').toISOString(), pressedAt: when(1, '09:05').toISOString(), late: true }] } });
    expect(res.body.booking.actions).toContain('respond_no_show');
    await post(app, worker, `/api/bookings/${b._id}/no-show/respond`, { answer: 'dispute', note: 'I was there' });
    const shown = (await get(app, admin, `/api/admin/bookings/${b._id}`)).body.booking;
    expect(shown.visit).toMatchObject({ codeShownAt: null, days: [{ proof: 'code', late: true }] }); // the time belongs to the code: this is a new one
    expect(shown.visitRecord.state).not.toBe('changed');
  });
  test('a code that waited, was changed by the customer, and then she reported him: kept as his word for the admin; the report stays as it is', async () => {
    const b = await planned(app, customer, worker);
    const c = await codeFor(app, customer, b._id);
    go(1, '10:00');
    const fresh = (await newArrivalCode(app, customer, b._id)).body.booking.visit.code;
    go(1, '11:30');
    await press(customer, b._id, 'no-show');
    go(1, '13:05');
    const old = c === fresh ? wrong(c) : c;
    expect(code(await checkIn(app, worker, b._id, { code: old, pressedAt: when(1, '12:00').toISOString(), sentAt: when(1, '13:05').toISOString() }))).toEqual([400, 'ARRIVE_ONLY_CODE']); // pressed after the report
    const res = await checkIn(app, worker, b._id, { code: old, pressedAt: when(1, '09:05').toISOString(), sentAt: when(1, '13:05').toISOString() });
    expect(res.body.arrival).toEqual({ day: dayOf(1), proof: 'word', place: null, codeDidNotFit: true });
    expect(res.body.booking.actions).toContain('respond_no_show');
    const shown = (await get(app, admin, `/api/admin/bookings/${b._id}`)).body.booking;
    expect(shown.visit).toMatchObject({ wrongTries: 2, days: [{ proof: 'word', noCode: 'code_did_not_fit', late: true, pressedAt: when(1, '09:05').toISOString() }] });
    await sweepBookings({ now: when(4, '12:00') });
    expect(await Booking.findById(b._id).lean()).toMatchObject({ status: 'cancelled', outcome: 'worker_no_show' }); // his word alone changes nothing
  });
  test('a code is used up by every confirmed arrival, also by the "Yes" of the customer', async () => {
    const b = await planned(app, customer, worker);
    go(0, '15:00');
    const c = await codeFor(app, customer, b._id);
    await checkIn(app, worker, b._id); // a look at the work, without the code
    expect((await press(customer, b._id, 'arrival')).status).toBe(400);
    expect((await post(app, customer, `/api/bookings/${b._id}/arrival`, { here: true })).status).toBe(200);
    go(1, '09:05');
    expect(code(await checkIn(app, worker, b._id, { code: c }))).toEqual([400, 'CODE_WRONG']); // he is not there, but he knows the code of yesterday
    expect((await post(app, customer, `/api/bookings/${b._id}/arrival`, { here: true })).body.booking.visit.days).toHaveLength(2); // "The worker has arrived"
    go(2, '09:00');
    expect(code(await checkIn(app, worker, b._id, { code: c }))).toEqual([400, 'CODE_WRONG']);
    expect(await codeFor(app, customer, b._id)).not.toBe(c);
  });
  test('the evening before he looked at the work and forgot "Finished for today": the code of the planned morning confirms the planned day', async () => {
    const b = await planned(app, customer, worker);
    go(0, '18:00');
    await checkIn(app, worker, b._id);
    go(1, '09:05');
    expect((await bookingFor(app, worker, b._id)).visitActions).toContain('arrive');
    const res = await checkIn(app, worker, b._id, { code: await codeFor(app, customer, b._id) });
    expect(res.body.arrival).toMatchObject({ day: dayOf(1), proof: 'code' });
    go(1, '11:30');
    expect(code(await press(customer, b._id, 'no-show'))).toEqual([400, 'NO_SHOW_ARRIVED']);
    expect((await visitCheck(b._id)).state).toBe('sealed');
  });
  test('a report that nobody answered: a confirmed arrival counts, also when the server stopped before it was copied to the booking', async () => {
    const b = await planned(app, customer, worker);
    const c = await codeFor(app, customer, b._id);
    go(1, '11:30');
    await press(customer, b._id, 'no-show');
    await checkIn(app, worker, b._id, { code: c });
    await Booking.collection.updateOne({ code: b.code }, { $set: { 'checkIn.firstAt': null, 'checkIn.lastDay': null, 'checkIn.provenDay': null } });
    await sweepBookings({ now: when(4, '12:00') });
    expect(await Booking.findById(b._id).lean()).toMatchObject({ status: 'cancelled', outcome: 'closed_no_fault' });
  });
  test('one look at the place on one day of our clock, also when a changed page sends several days at once', async () => {
    const b = await planned(app, customer, worker);
    await savePlace(app, customer, b._id, HOME);
    go(3, '20:00');
    const sentAt = when(3, '20:00').toISOString();
    const places = [];
    for (const n of [1, 2, 3]) {
      places.push((await checkIn(app, worker, b._id, { pressedAt: when(n, '09:00').toISOString(), sentAt, noCode: 'nobody_home', reading: n === 2 ? FAR : NEAR })).body.arrival.place);
      await endDay(app, worker, b._id, { pressedAt: when(n, '17:00').toISOString(), sentAt });
    }
    expect(places).toEqual(['near', null, null]);
    go(4, '09:00');
    expect((await checkIn(app, worker, b._id, { noCode: 'nobody_home', reading: NEAR })).body.arrival.place).toBe('near');
  });
  test('a report that nobody answered, after a confirmed arrival: closed for nobody\'s fault; without one as before', async () => {
    for (const [proven, outcome] of [[true, 'closed_no_fault'], [false, 'worker_no_show']]) {
      const b = await planned(app, customer, worker);
      const c = await codeFor(app, customer, b._id);
      go(1, '11:30');
      await press(customer, b._id, 'no-show');
      if (proven) await checkIn(app, worker, b._id, { code: c });
      await sweepBookings({ now: when(4, '12:00') });
      expect(await Booking.findById(b._id).lean()).toMatchObject({ status: 'cancelled', outcome });
      await Booking.collection.deleteMany({});
    }
  });
  test('an arrival that waited, whose code was used or changed: kept as his word, never lost', async () => {
    const b = await planned(app, customer, worker);
    const c = await codeFor(app, customer, b._id);
    go(1, '08:00');
    const fresh = (await newArrivalCode(app, customer, b._id)).body.booking.visit.code;
    go(1, '12:40');
    const res = await checkIn(app, worker, b._id, { code: c === fresh ? wrong(c) : c, pressedAt: '2020-01-01T09:05:00Z', sentAt: '2020-01-01T12:40:00Z' }); // and a wrong clock
    expect(res.body.arrival).toEqual({ day: dayOf(1), proof: 'word', place: null, codeDidNotFit: true });
    expect(res.body.booking.visit.days[0]).toMatchObject({ pressedAt: when(1, '09:05').toISOString(), at: when(1, '12:40').toISOString(), late: true });
    expect((await get(app, admin, `/api/admin/bookings/${b._id}`)).body.booking.visit.days[0].noCode).toBe('code_did_not_fit');
    expect((await visitCheck(b._id)).state).toBe('sealed');
  });
  test('three days that waited in the phone, sent one after the other', async () => {
    const b = await planned(app, customer, worker);
    go(3, '20:00');
    const sentAt = when(3, '20:00').toISOString();
    for (const n of [1, 2, 3]) {
      expect((await checkIn(app, worker, b._id, { pressedAt: when(n, '09:00').toISOString(), sentAt })).body.arrival.day).toBe(dayOf(n));
      expect((await endDay(app, worker, b._id, { pressedAt: when(n, '17:00').toISOString(), sentAt })).status).toBe(200);
    }
    expect((await visitOf(b._id)).days.map((d) => [d.day, d.end.pressedAt])).toEqual([1, 2, 3].map((n) => [dayOf(n), when(n, '17:00')]));
  });
  test('work over midnight: the day goes on; the next arrival after its end', async () => {
    const b = await planned(app, customer, worker);
    go(1, '20:00');
    await checkIn(app, worker, b._id);
    go(2, '02:00');
    expect(code(await checkIn(app, worker, b._id))).toEqual([409, 'ARRIVED_ALREADY']);
    expect((await endDay(app, worker, b._id)).body.booking.visit.days).toHaveLength(1);
    go(2, '10:00');
    expect((await checkIn(app, worker, b._id)).body.arrival.day).toBe(dayOf(2));
  });
  test('a day that was never ended: shown as it is, and the next day is possible', async () => {
    const b = await planned(app, customer, worker);
    go(1, '09:00');
    await checkIn(app, worker, b._id);
    go(2, '09:00');
    const res = await checkIn(app, worker, b._id);
    expect(res.body.booking.visit.days.map((d) => [d.open, d.end])).toEqual([[false, null], [true, null]]);
    expect(code(await endDay(app, worker, b._id))).toEqual([200, undefined]);
    expect(code(await endDay(app, worker, b._id))).toEqual([400, 'DAY_NOT_OPEN']);
  });
  test('(f) two jobs on the same day', async () => {
    const [b, b2] = [await planned(app, customer, worker), await planned(app, stranger, worker)];
    go(1, '09:00');
    expect((await checkIn(app, worker, b._id)).status).toBe(200);
    expect((await checkIn(app, worker, b2._id)).status).toBe(200);
  });
  test('(i) the booking was cancelled while he was offline: a clear sentence', async () => {
    const b = await planned(app, customer, worker);
    await post(app, customer, `/api/bookings/${b._id}/cancel`, { reason: 'plans_changed' });
    go(1, '09:00');
    const res = await checkIn(app, worker, b._id);
    expect(code(res)).toEqual([409, 'VISIT_BOOKING_CLOSED']);
    expect(res.body.message).toMatch(/not open any more/);
  });
  test('(j) she saved the place at her office: "far", and nothing bad follows', async () => {
    const b = await planned(app, customer, worker);
    await savePlace(app, customer, b._id, FAR);
    go(1, '09:00');
    expect((await checkIn(app, worker, b._id, { noCode: 'other', reading: NEAR })).body.arrival).toMatchObject({ proof: 'word', place: 'far' });
    await press(worker, b._id, 'confirm-done');
    expect((await press(customer, b._id, 'confirm-done')).body.booking).toMatchObject({ status: 'completed', outcome: 'completed' });
  });
  test('an open dispute: no arrival, as with every other button', async () => {
    const b = await planned(app, customer, worker);
    go(1, '11:30');
    await press(customer, b._id, 'no-show');
    await post(app, worker, `/api/bookings/${b._id}/no-show/respond`, { answer: 'dispute' });
    expect(code(await checkIn(app, worker, b._id, { code: '1234' }))).toEqual([400, 'DISPUTE_OPEN']);
  });
});

describe('the saved place', () => {
  test('too rough is refused; five decimals are kept; it can be deleted; nobody sees more than "there is one"', async () => {
    const b = await planned(app, customer, worker);
    expect(code(await savePlace(app, customer, b._id, { ...HOME, radius: 1001 }))).toEqual([400, 'PLACE_TOO_ROUGH']);
    expect((await savePlace(app, customer, b._id, { lat: 33.684412345, lon: 73.047998765, radius: 14.2 })).body.booking.visit.placeSaved).toBe(true);
    expect((await visitOf(b._id)).place).toEqual({ lat: 33.68441, lon: 73.048, radius: 15 });
    expect((await bookingFor(app, worker, b._id)).visit.placeSaved).toBe(true);
    expect((await savePlace(app, worker, b._id, HOME)).status).toBe(403);
    expect((await deletePlace(app, customer, b._id)).body.booking.visit.placeSaved).toBe(false);
    expect((await deletePlace(app, customer, b._id)).status).toBe(200); // twice
    expect((await visitOf(b._id)).place).toBeUndefined();
  });
  const gone = async (id) => { const v = await visitOf(id); expect([v.place, v.code, Boolean(v.placeDeletedAt)]).toEqual([undefined, undefined, true]); };
  const saved = async () => { const b = await planned(app, customer, worker); await savePlace(app, customer, b._id, HOME); return b; };
  test('is deleted with the code when the booking is closed: completed, cancelled, automatic, no-show, by an admin', async () => {
    const ways = {
      completed: async (b) => { go(1, '09:00'); await checkIn(app, worker, b._id); await press(worker, b._id, 'confirm-done'); await press(customer, b._id, 'confirm-done'); },
      cancelled: async (b) => { await post(app, worker, `/api/bookings/${b._id}/cancel`, { reason: 'emergency' }); },
      automatic: async (b) => { go(1, '18:00'); await press(customer, b._id, 'confirm-done'); await sweepBookings({ now: when(5, '12:00') }); },
      admitted: async (b) => { go(1, '12:00'); await press(customer, b._id, 'no-show'); await post(app, worker, `/api/bookings/${b._id}/no-show/respond`, { answer: 'admit' }); },
      admin: async (b) => {
        go(1, '12:00');
        await press(customer, b._id, 'no-show');
        await post(app, worker, `/api/bookings/${b._id}/no-show/respond`, { answer: 'dispute' });
        expect((await visitOf(b._id)).place).toBeDefined(); // still open
        expect((await api(app, admin.cookie).patch(`/api/admin/bookings/${b._id}/dispute`).send({ decision: 'no_show_rejected', note: 'Synthetic decision.' })).status).toBe(200);
      },
    };
    for (const [name, close] of Object.entries(ways)) {
      const b = await saved();
      await close(b);
      expect((await Booking.findById(b._id).lean()).closedAt, name).not.toBeNull();
      await gone(b._id);
      await Booking.collection.deleteMany({});
    }
  });
  test('the daily job deletes it a week after the planned day and the last arrival, and on closed bookings', async () => {
    const b = await saved();
    expect(await deleteOldPlaces({ now: when(8, '23:00') })).toEqual({ deleted: 0 });
    expect(await deleteOldPlaces({ now: when(9, '01:00') })).toEqual({ deleted: 1 });
    expect((await visitOf(b._id)).code).toMatch(/^\d{4}$/); // the booking goes on
    await Booking.collection.deleteMany({});
    const b2 = await saved();
    await Booking.collection.updateOne({ code: b2.code }, { $set: { status: 'completed' } }); // closed, and the deleting did not happen
    expect(await deleteOldPlaces({ now: when(1, '12:00') })).toEqual({ deleted: 1 });
    await gone(b2._id);
  });
});

describe('when something fails in between', () => {
  test('a seal, a notification or the copy never stops an arrival; the copy is repaired', async () => {
    const b = await planned(app, customer, worker);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(VisitEntry, 'create').mockRejectedValue(new Error('x'));
    vi.spyOn(Notification, 'create').mockRejectedValue(new Error('x'));
    go(1, '09:00');
    expect((await checkIn(app, worker, b._id)).status).toBe(200);
    vi.restoreAllMocks();
    expect((await visitCheck(b._id)).state).toBe('incomplete');
    await Booking.collection.updateOne({ code: b.code }, { $set: { 'checkIn.firstAt': null, 'checkIn.lastDay': null } }); // as after a stop before the copy
    expect((await press(worker, b._id, 'confirm-done')).status).toBe(200);
    expect(await copy(b._id)).toMatchObject({ firstAt: when(1, '09:00'), lastDay: dayOf(1) });
  });
  test('opening the page repairs it too', async () => {
    const b = await planned(app, customer, worker);
    go(1, '09:00');
    await checkIn(app, worker, b._id, { code: await codeFor(app, customer, b._id) });
    await Booking.collection.updateOne({ code: b.code }, { $set: { 'checkIn.firstAt': null, 'checkIn.lastDay': null, 'checkIn.provenDay': null } });
    expect((await bookingFor(app, worker, b._id)).actions).toContain('confirm_done');
    await Booking.collection.updateOne({ code: b.code }, { $set: { 'checkIn.provenDay': null } });
    go(1, '12:00');
    expect(code(await press(customer, b._id, 'no-show'))).toEqual([400, 'NO_SHOW_ARRIVED']);
  });
});

describe('the sealed record', () => {
  test('a change in the database is found; nothing private is in it', async () => {
    const b = await planned(app, customer, worker);
    await savePlace(app, customer, b._id, HOME);
    go(1, '09:00');
    await checkIn(app, worker, b._id, { noCode: 'refuses', reading: FAR });
    const entry = await VisitEntry.findOne({ booking: b.code }).lean();
    expect(entry.content).toEqual({ step: { by: 'worker', day: dayOf(1), proof: 'word', noCode: 'refuses', place: 'far', phoneTime: when(1, '09:00').toISOString(), late: false } });
    expect(await AuditLog.countDocuments({ action: 'visit.sealed', targetType: 'JobVisit', targetId: String(b._id) })).toBe(1);
    await rawVisit(b._id, { $set: { 'days.0.arrival.proof': 'code' } });
    expect(await visitCheck(b._id)).toMatchObject({ state: 'changed', problems: [{ code: 'visit_differs', key: `arrived:${dayOf(1)}`, part: 'step' }] });
    await rawVisit(b._id, { $set: { days: [] } });
    expect((await visitCheck(b._id)).state).toBe('changed');
    await VisitEntry.collection.deleteMany({});
    expect((await visitCheck(b._id)).problems).toEqual([expect.objectContaining({ code: 'entry_missing' })]);
  });
  test('an arrival that was written into the database by hand has no seal', async () => {
    const b = await planned(app, customer, worker);
    const at = when(1, '09:00');
    await rawVisit(b._id, { $set: { days: [{ day: dayOf(1), arrival: { at, pressedAt: at, late: false, by: 'worker', proof: 'code' }, customerSays: null, checklists: [], end: null }] } });
    go(1, '12:00');
    expect((await visitCheck(b._id))).toMatchObject({ state: 'incomplete', problems: [{ code: 'step_not_recorded' }] });
  });
});

describe('a booking from before Module 10', () => {
  const oldOne = async () => { const b = await planned(app, customer, worker); await Booking.collection.updateOne({ code: b.code }, { $unset: { checkIn: 1 } }); await JobVisit.collection.deleteMany({}); return b; };
  test('goes on exactly as before: no arrival needed, no visit, "did not come" as before', async () => {
    const b = await oldOne();
    go(1, '11:30');
    const mine = await bookingFor(app, worker, b._id);
    expect([mine.visit, mine.visitActions, mine.actions]).toEqual([null, ['report'], ['cancel', 'confirm_done']]);
    expect((await get(app, worker, '/api/bookings/mine')).body.bookings[0].visit).toBeNull();
    expect(code(await checkIn(app, worker, b._id))).toEqual([400, 'VISIT_NOT_HERE']);
    expect(code(await newArrivalCode(app, customer, b._id))).toEqual([400, 'VISIT_NOT_HERE']);
    expect((await bookingFor(app, customer, b._id)).actions).toContain('report_no_show');
    await press(worker, b._id, 'confirm-done');
    expect((await press(customer, b._id, 'confirm-done')).body.booking.status).toBe('completed');
    expect(await JobVisit.countDocuments()).toBe(0);
  });
});
