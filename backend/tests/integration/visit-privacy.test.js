// Module 10: what must never leave the server, and "Tell the admin". A code and a coordinate are searched for in every answer, notification,
// audit entry, sealed entry, export and log line. Synthetic accounts and a made-up place.
import { describe, test, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import AuditLog from '../../models/AuditLog.js';
import Booking from '../../models/Booking.js';
import JobVisit from '../../models/JobVisit.js';
import Notification from '../../models/Notification.js';
import SafetyReport from '../../models/SafetyReport.js';
import User from '../../models/User.js';
import VisitEntry from '../../models/VisitEntry.js';
import WorkRecordEntry from '../../models/WorkRecordEntry.js';
import { createApp } from '../../app.js';
import { startTestDb, stopTestDb } from '../helpers/testDb.js';
import { api } from '../helpers/api.js';
import { makeAdmin, makeCustomer, makeWorker } from '../helpers/module4.js';
import { get, post } from '../helpers/module8.js';
import { HOME, NEAR, ROUGH, bookingFor, checkIn, codeFor, dayOf, endDay, login, planned, rawVisit, savePlace, sendList, tellAdmin, travel, visitCheck, visitKeys, visitOf } from '../helpers/module10.js';

let app; let admin; let worker; let customer; let stranger;
beforeAll(async () => {
  await startTestDb();
  app = createApp();
  [admin, worker, customer, stranger] = [await makeAdmin(app), await makeWorker(app), await makeCustomer(app), await makeCustomer(app, { name: 'Other Person (synthetic)' })];
  admin.user = await User.findOne({ role: 'admin' }).lean();
}, 120000);
afterAll(async () => { vi.useRealTimers(); await stopTestDb(); });
beforeEach(async () => { for (const M of [AuditLog, Booking, JobVisit, Notification, SafetyReport, VisitEntry, WorkRecordEntry]) await M.collection.deleteMany({}); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
const code = (res) => [res.status, res.body.code];
const go = (n, time) => { travel(n, time); login(worker, customer, stranger, admin); };
const patch = (id, body) => api(app, admin.cookie).patch(`/api/admin/safety-reports/${id}`).send(body);

const PLACES = /33\.68|33\.56|73\.04|73\.01|73\.05|"lat":|"lon":|latitude|longitude/;
const EXPORTS = ['audit', 'identity', 'evidence', 'users', 'bookings', 'reviews', 'payments'];

test('no coordinate and no code in any answer, notification, audit entry, sealed entry, export or log line; the code only in her own answer', async () => {
  const logs = [];
  for (const m of ['log', 'info', 'warn', 'error']) vi.spyOn(console, m).mockImplementation((...a) => logs.push(a.map(String).join(' ')));
  const b = await planned(app, customer, worker);
  const CODE = '9473'; // a number that is nowhere else by accident
  await rawVisit(b._id, { $set: { code: CODE } });
  const hers = [];
  const others = [];
  const keep = (list, res) => { list.push(JSON.stringify(res.body)); return res; };
  keep(hers, await savePlace(app, customer, b._id, HOME));
  go(1, '09:00');
  keep(others, await checkIn(app, worker, b._id, { code: '9999', reading: NEAR })); // wrong
  keep(others, await checkIn(app, worker, b._id, { noCode: 'other', reading: ROUGH }));
  keep(others, await checkIn(app, worker, b._id, { noCode: 'other', reading: { lat: 33.6841, lon: 990.0479, radius: 5 } })); // refused
  keep(others, await checkIn(app, worker, b._id, { code: CODE, reading: NEAR }));
  keep(others, await sendList(app, worker, b._id, [{ item: 'ladder', answer: 'done' }]));
  keep(others, await tellAdmin(app, worker, b._id, { kind: 'danger', text: 'Zebra words' }));
  keep(others, await endDay(app, worker, b._id));
  for (const url of [`/api/bookings/${b._id}`, '/api/bookings/mine', '/api/notifications?limit=50', `/api/bookings/${b._id}/record`]) {
    keep(others, await get(app, worker, url));
    keep(hers, await get(app, customer, url));
  }
  for (const url of [`/api/admin/bookings/${b._id}`, '/api/admin/bookings', '/api/admin/safety-reports', '/api/admin/audit', '/api/admin/records', ...EXPORTS.map((k) => `/api/admin/exports/${k}`)]) {
    const res = await get(app, admin, url);
    expect(res.status, url).toBe(200);
    others.push(res.text);
  }
  const stored = [await Notification.find().lean(), await AuditLog.find().lean(), await VisitEntry.find().lean(), await WorkRecordEntry.find().lean(), await Booking.find().lean()].map((x) => JSON.stringify(x));
  for (const text of [...others, ...stored, logs.join('\n')]) { expect(text).not.toContain(CODE); expect(text).not.toMatch(PLACES); }
  for (const text of hers) expect(text).not.toMatch(PLACES);
  expect(await visitOf(b._id)).toMatchObject({ place: { lat: 33.6844, lon: 73.0479, radius: 15 } }); // it was really there; the worker's is nowhere
  expect(JSON.stringify(await visitOf(b._id))).not.toMatch(/33\.68445|33\.6846|73\.0481/);
  expect(hers.some((t) => /"code":"\d{4}"/.test(t))).toBe(true);
  expect((await visitCheck(b._id)).state).toBe('sealed');
});
test('an unexpected failure says and logs nothing of the request', async () => {
  const logs = [];
  vi.spyOn(console, 'error').mockImplementation((...a) => logs.push(a.map(String).join(' ')));
  const b = await planned(app, customer, worker);
  vi.spyOn(JobVisit, 'findOneAndUpdate').mockImplementation(() => { throw new Error('storage problem'); });
  const res = await savePlace(app, customer, b._id, HOME);
  expect(res.status).toBe(500);
  expect(JSON.stringify(res.body) + logs.join('\n')).not.toMatch(PLACES);
});

describe('GET /api/meta/safety', () => {
  test('ids and numbers only, for everyone', async () => {
    const res = await get(app, null, '/api/meta/safety');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    expect(JSON.stringify(res.body)).not.toMatch(PLACES);
  });
});

describe('"Tell the admin"', () => {
  test('the way of a report: open, seen, closed with a reply; only the person hears it, the other one never learns of it', async () => {
    const b = await planned(app, customer, worker);
    const res = await tellAdmin(app, worker, b._id, { kind: 'threat', text: '  Zebra words, call me 03001234567 ' });
    expect(res.status).toBe(201);
    const [r] = res.body.booking.safetyReports;
    expect(r).toMatchObject({ code: expect.stringMatching(/^SR-\d{4}-\d{6}$/), kind: 'threat', text: 'Zebra words, call me 03001234567', status: 'open', reply: null });
    const list = (await get(app, admin, '/api/admin/safety-reports?status=open')).body;
    expect(list).toMatchObject({ open: 1, total: 1, page: 1 });
    expect(list.reports[0]).toMatchObject({ code: r.code, role: 'worker', booking: { _id: b._id, code: b.code }, worker: { name: expect.any(String) }, customer: { name: expect.any(String) } });
    expect((await get(app, admin, '/api/admin/stats/bookings')).body.queues.openSafetyReports).toBe(1);

    expect((await patch(r._id, { status: 'seen' })).body).toMatchObject({ report: { status: 'seen', seenAt: expect.any(String) }, open: 0 });
    expect((await patch(r._id, { status: 'seen' })).status).toBe(200); // twice
    expect(await Notification.countDocuments({ type: 'safety_report_closed' })).toBe(0);
    expect((await patch(r._id, { status: 'closed', reply: { code: 'contacted', note: 'We called you.' } })).body.report).toMatchObject({ status: 'closed', reply: { code: 'contacted', note: 'We called you.' } });
    expect(code(await patch(r._id, { status: 'closed', reply: { code: 'noted' } }))).toEqual([409, 'SAFETY_REPORT_CHANGED']);
    expect((await bookingFor(app, worker, b._id)).safetyReports[0]).toMatchObject({ status: 'closed', reply: { code: 'contacted', note: 'We called you.' } });
    const notes = await Notification.find({ type: 'safety_report_closed' }).lean();
    expect(notes.map((n) => [String(n.user), n.params])).toEqual([[String(worker.user._id), { bookingId: b._id, bookingCode: b.code, reasonCode: 'contacted' }]]);

    const other = JSON.stringify([(await bookingFor(app, customer, b._id)), (await get(app, customer, '/api/bookings/mine')).body, (await get(app, customer, '/api/notifications?limit=50')).body, (await get(app, customer, `/api/bookings/${b._id}/record`)).body]);
    for (const words of ['Zebra', r.code, 'threat', 'We called you']) expect(other).not.toContain(words);
    const audit = await AuditLog.find({ action: /^safety_report\./ }).sort({ seq: 1 }).lean();
    expect(audit.map((a) => [a.action, a.details])).toEqual(['opened', 'seen', 'closed'].map((x) => [`safety_report.${x}`, { code: r.code, booking: b.code, kind: 'threat' }]));
    expect(JSON.stringify(await AuditLog.find().lean())).not.toMatch(/Zebra|We called you/);
    expect(await visitKeys(b.code)).toEqual([`report:${r._id}`]);
    expect((await visitCheck(b._id)).state).toBe('sealed');
  });
  test('the words of a report that were changed in the database are found', async () => {
    const b = await planned(app, customer, worker);
    await tellAdmin(app, customer, b._id, { text: 'Zebra words' });
    await SafetyReport.collection.updateMany({}, { $set: { text: 'Nothing' } });
    expect((await visitCheck(b._id)).state).toBe('changed');
    expect((await get(app, admin, `/api/admin/bookings/${b._id}`)).body.booking.visitRecord.state).toBe('changed');
  });
  test('limits: three open ones a person, the text, a CNIC number, who and when', async () => {
    const b = await planned(app, customer, worker);
    for (let i = 0; i < 3; i += 1) expect((await tellAdmin(app, worker, b._id)).status).toBe(201);
    expect(code(await tellAdmin(app, worker, b._id))).toEqual([400, 'SAFETY_REPORT_LIMIT']);
    expect((await tellAdmin(app, customer, b._id)).status).toBe(201); // her own three
    expect((await tellAdmin(app, customer, b._id, { text: 'x'.repeat(301) })).status).toBe(400);
    expect((await tellAdmin(app, customer, b._id, { text: '35202-1234567-1' })).status).toBe(400);
    expect((await tellAdmin(app, customer, b._id, { kind: 'complaint' })).status).toBe(400);
    expect(code(await tellAdmin(app, stranger, b._id))).toEqual([404, 'BOOKING_NOT_FOUND']);
    expect((await tellAdmin(app, admin, b._id)).status).toBe(403);
  });
  test('until 14 days after the end; also for a booking from before Module 10', async () => {
    const b = await planned(app, customer, worker);
    await Booking.collection.updateOne({ code: b.code }, { $unset: { checkIn: 1 } });
    await JobVisit.collection.deleteMany({});
    go(1, '16:00');
    for (const who of [worker, customer]) await post(app, who, `/api/bookings/${b._id}/confirm-done`);
    go(15, '15:00');
    expect((await tellAdmin(app, worker, b._id)).status).toBe(201);
    expect((await visitCheck(b._id)).state).toBe('sealed');
    go(15, '17:00');
    expect(code(await tellAdmin(app, worker, b._id))).toEqual([400, 'SAFETY_REPORT_NOT_NOW']);
  });
  test('the admin routes are for admins; bad input is refused', async () => {
    for (const who of [worker, customer]) expect((await get(app, who, '/api/admin/safety-reports')).status).toBe(403);
    expect(code(await patch('64b000000000000000000001', { status: 'seen' }))).toEqual([404, 'SAFETY_REPORT_NOT_FOUND']);
    for (const body of [{ status: 'closed' }, { status: 'open' }, { status: 'closed', reply: { code: 'other', more: 1 } }, {}]) expect((await patch('64b000000000000000000001', body)).status).toBe(400);
  });
});
test('the comparison of a case knows nothing of the arrivals: the admin reads them from the booking, next to it', async () => {
  const b = await planned(app, customer, worker);
  go(1, '09:00');
  await checkIn(app, worker, b._id, { code: await codeFor(app, customer, b._id) });
  for (const who of [worker, customer]) await post(app, who, `/api/bookings/${b._id}/confirm-done`);
  const res = await post(app, customer, `/api/bookings/${b._id}/cases`, { kind: 'quality', card: 'bad_quality', text: '', claims: [{ kind: 'bad_quality', amount: null, who: null }] });
  expect(res.status).toBe(201);
  const page = await get(app, admin, `/api/admin/cases/${res.body.case._id}`);
  expect(page.status).toBe(200);
  expect(JSON.stringify(page.body)).not.toMatch(/checkIn|"arrival"|codeTries|visitRecord/);
  expect((await get(app, admin, `/api/admin/bookings/${b._id}`)).body.booking).toMatchObject({ visit: { days: [{ day: dayOf(1), proof: 'code' }] }, visitRecord: { state: expect.any(String) } });
});
