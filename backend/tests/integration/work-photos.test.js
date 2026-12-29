// Module 8, photos of the work: upload, windows, limits, privacy, delete, report, the admin's decision, the time limit and the
// clean-up. Synthetic accounts and pictures, in-memory MongoDB.
import { describe, test, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import mongoose from 'mongoose';
import sharp from 'sharp';
import AuditLog from '../../models/AuditLog.js';
import Booking from '../../models/Booking.js';
import EvidenceFile from '../../models/EvidenceFile.js';
import Notification from '../../models/Notification.js';
import WorkPhoto from '../../models/WorkPhoto.js';
import WorkRecordEntry from '../../models/WorkRecordEntry.js';
import { createApp } from '../../app.js';
import { WORK_RECORD } from '../../config/workRecord.js';
import { cleanUpPhotos } from '../../services/record/photos.js';
import { startTestDb, stopTestDb } from '../helpers/testDb.js';
import { api } from '../helpers/api.js';
import { exifHasGps, heicHeader, jpeg, jpegWithGps, pdfBytes, png } from '../helpers/images.js';
import { acceptedBooking, act, completedBooking, makeAdmin, makeCustomer, makeWorker, shiftBooking } from '../helpers/module4.js';
import { checkOf, get, keysOf, post, rawBooking } from '../helpers/module8.js';

let app;
let admin;
let worker;
let customer;
let stranger;
beforeAll(async () => {
  await startTestDb();
  app = createApp();
  [admin, worker, customer, stranger] = [await makeAdmin(app), await makeWorker(app), await makeCustomer(app), await makeCustomer(app, { name: 'Other Person (synthetic)' })];
}, 120000);
afterAll(stopTestDb);
beforeEach(async () => { for (const M of [AuditLog, Booking, EvidenceFile, Notification, WorkPhoto, WorkRecordEntry]) await M.collection.deleteMany({}); });
afterEach(() => vi.restoreAllMocks());

let seed = 100;
const picture = () => jpeg((seed += 1));
const upload = async (who, id, { stage = 'before', consent = 'true', file, extra = {} } = {}) => {
  const req = api(app, who.cookie).post(`/api/bookings/${id}/photos`);
  for (const [k, v] of Object.entries({ stage, consent, ...extra })) if (v !== null) req.field(k, v);
  const bytes = file === undefined ? await picture() : file;
  if (bytes) req.attach('image', bytes, { filename: 'x.jpg', contentType: 'image/jpeg' });
  return req;
};
const add = async (who, id, options) => {
  const res = await upload(who, id, options);
  if (res.status !== 201) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
  return res.body.booking.workPhotos.at(-1);
};
const file = (who, id, photoId) => get(app, who, `/api/bookings/${id}/photos/${photoId}/file`);
const code = (res) => [res.status, res.body.code];
const report = (who, id, photoId, reason = 'person_visible') => post(app, who, `/api/bookings/${id}/photos/${photoId}/report`, { reason });
const decide = (photoId, body) => api(app, admin.cookie).patch(`/api/admin/work-photos/${photoId}`).send(body);
const hours = (n) => new Date(Date.now() + n * 3600000);

describe('uploading', () => {
  test('a photo: stored small, as WebP, without metadata; both people see it; the record has it', async () => {
    const b = await acceptedBooking(app, customer, worker);
    const res = await upload(worker, b._id, { file: await jpegWithGps(1) });
    expect(res.status).toBe(201);
    const [p] = res.body.booking.workPhotos;
    expect(p).toEqual({ _id: expect.any(String), by: 'worker', stage: 'before', status: 'kept', at: expect.any(String), width: 64, height: 48, removedAt: null, removedBy: null, removeReason: null, report: null, canSee: true, canDelete: true, canReport: true });
    expect(res.body.booking.photoActions).toEqual({ before: { add: true, left: 2 }, after: { add: true, left: 3 } });
    const seen = await file(customer, b._id, p._id);
    expect(seen.status).toBe(200);
    expect(seen.headers).toMatchObject({ 'content-type': 'image/webp', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline' });
    const meta = await sharp(seen.body).metadata();
    expect([meta.format, exifHasGps(meta.exif)]).toEqual(['webp', false]);
    expect(await keysOf(b._id)).toEqual([`photo_added:${p._id}`]);
    expect((await get(app, customer, `/api/bookings/${b._id}`)).body.booking.workPhotos[0]).toMatchObject({ _id: p._id, canDelete: false, canReport: true });
    expect(await checkOf(b._id)).toMatchObject({ state: 'sealed', problems: [] });
  });
  test('at most 1280 pixels', async () => {
    const b = await acceptedBooking(app, customer, worker);
    expect(await add(worker, b._id, { file: await jpeg(7, 1600, 800) })).toMatchObject({ width: WORK_RECORD.PHOTO_MAX_SIDE_PX, height: 640 });
  });
  test('what is refused, and nothing is stored', async () => {
    const b = await acceptedBooking(app, customer, worker);
    expect(code(await upload(worker, b._id, { file: null }))).toEqual([400, 'PHOTO_REQUIRED']);
    expect(code(await upload(worker, b._id, { file: pdfBytes() }))).toEqual([400, 'PHOTO_PDF']);
    expect(code(await upload(worker, b._id, { file: heicHeader() }))).toEqual([400, 'PHOTO_NOT_JPG_PNG']);
    expect(code(await upload(worker, b._id, { file: Buffer.from('hello, this is text') }))).toEqual([400, 'PHOTO_NOT_IMAGE']);
    expect(code(await upload(worker, b._id, { file: Buffer.alloc(4 * 1024 * 1024 + 1) }))).toEqual([413, 'PHOTO_TOO_LARGE']);
    expect(code(await upload(worker, b._id, { stage: 'side' }))).toEqual([400, 'WORK_PHOTO_STAGE_INVALID']);
    expect(code(await upload(worker, b._id, { consent: null }))).toEqual([400, 'CONSENT_REQUIRED']);
    expect((await upload(worker, b._id, { extra: { slot: '9' } })).status).toBe(400);
    expect((await upload(stranger, b._id)).status).toBe(404);
    expect((await upload({}, b._id)).status).toBe(401);
    expect((await upload(admin, b._id)).status).toBe(403);
    expect([await EvidenceFile.countDocuments(), await WorkPhoto.countDocuments()]).toEqual([0, 0]);
  });
  test('three per person and stage, also when four come at the same moment; no bytes are left behind', async () => {
    const b = await acceptedBooking(app, customer, worker);
    const results = await Promise.all([1, 2, 3, 4].map(() => upload(worker, b._id)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 201, 201, 400]);
    expect(results.find((r) => r.status === 400).body).toMatchObject({ code: 'WORK_PHOTO_LIMIT', params: { max: 3 } });
    expect((await WorkPhoto.find().lean()).map((p) => p.slot).sort()).toEqual([1, 2, 3]);
    expect(await EvidenceFile.countDocuments()).toBe(3);
    await add(customer, b._id);
    await add(worker, b._id, { stage: 'after' });
    expect(await checkOf(b._id)).toMatchObject({ state: 'sealed', count: 5 });
  });
  test('the same picture twice in one booking', async () => {
    const b = await acceptedBooking(app, customer, worker);
    const same = await picture();
    await add(worker, b._id, { file: same });
    expect(code(await upload(customer, b._id, { file: same }))).toEqual([409, 'WORK_PHOTO_DUPLICATE']);
    expect(await EvidenceFile.countDocuments()).toBe(1);
  });
  test('only in the right time: not before the booking is accepted, no "before" after "Work done", "after" until 3 days later', async () => {
    const b = await acceptedBooking(app, customer, worker);
    await act(app, worker, b._id, 'confirm-done');
    expect(code(await upload(worker, b._id))).toEqual([400, 'WORK_PHOTO_NOT_NOW']);
    await add(worker, b._id, { stage: 'after' });
    await act(app, customer, b._id, 'confirm-done');
    await add(customer, b._id, { stage: 'after' });
    await shiftBooking(b._id, 24 * WORK_RECORD.AFTER_DAYS + 1);
    expect(code(await upload(worker, b._id, { stage: 'after' }))).toEqual([400, 'WORK_PHOTO_NOT_NOW']);
  });
  test('the space for all photos is limited', async () => {
    const b = await acceptedBooking(app, customer, worker);
    const p = await add(worker, b._id);
    const full = { $set: { size: WORK_RECORD.SPACE_MB * 1024 * 1024 } };
    await WorkPhoto.collection.updateOne({ _id: new mongoose.Types.ObjectId(p._id) }, full);
    expect(code(await upload(worker, b._id))).toEqual([409, 'WORK_PHOTO_SPACE_FULL']);
    await WorkPhoto.collection.updateOne({ _id: new mongoose.Types.ObjectId(p._id) }, { $set: { status: 'removed' } });
    await add(worker, b._id);
  });
  test('if saving fails, the bytes are removed and the message is general', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const b = await acceptedBooking(app, customer, worker);
    vi.spyOn(WorkPhoto, 'create').mockRejectedValue(new Error('secret detail'));
    const res = await upload(worker, b._id);
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('secret');
    expect(await EvidenceFile.countDocuments()).toBe(0);
  });
  test('two uploads at the same moment cannot pass the space limit together', async () => {
    const b = await acceptedBooking(app, customer, worker);
    const p = await add(worker, b._id);
    const real = WorkPhoto.create.bind(WorkPhoto);
    vi.spyOn(WorkPhoto, 'create').mockImplementationOnce(async (doc) => { // the other upload gets its facts first
      await WorkPhoto.collection.updateOne({ _id: new mongoose.Types.ObjectId(p._id) }, { $set: { size: WORK_RECORD.SPACE_MB * 1024 * 1024 } });
      return real(doc);
    });
    expect(code(await upload(worker, b._id))).toEqual([409, 'WORK_PHOTO_SPACE_FULL']);
    expect([await WorkPhoto.countDocuments(), await EvidenceFile.countDocuments(), await keysOf(b._id)]).toEqual([1, 1, [`photo_added:${p._id}`]]);
  });
  test('a photo that is deleted while the check is reading is not reported as missing', async () => {
    const b = await acceptedBooking(app, customer, worker);
    const p = await add(worker, b._id);
    const real = EvidenceFile.findById.bind(EvidenceFile);
    vi.spyOn(EvidenceFile, 'findById').mockImplementationOnce((id) => ({ lean: async () => { await api(app, worker.cookie).delete(`/api/bookings/${b._id}/photos/${p._id}`); return real(id).lean(); } }));
    expect((await checkOf(b._id, new Date())).state).toBe('waiting');
    expect((await checkOf(b._id)).state).toBe('sealed');
  });
  test('a database error after the photo has its seal never deletes the picture', async () => {
    const b = await acceptedBooking(app, customer, worker);
    vi.spyOn(WorkPhoto, 'exists').mockRejectedValueOnce(new Error('mocked'));
    const p = await add(worker, b._id);
    expect((await file(customer, b._id, p._id)).status).toBe(200);
    expect(await checkOf(b._id)).toMatchObject({ state: 'sealed', problems: [] });
  });
  test('the other person gets one notification for the first photo of a person and stage', async () => {
    const b = await acceptedBooking(app, customer, worker);
    await add(worker, b._id);
    await add(worker, b._id);
    await add(worker, b._id, { stage: 'after' });
    await add(customer, b._id);
    const list = await Notification.find({ type: 'work_photo_added' }).lean();
    expect(list.map((n) => String(n.user)).sort()).toEqual([customer.user._id, customer.user._id, worker.user._id].map(String).sort());
    expect(list[0].params).toEqual({ bookingId: b._id, bookingCode: b.code, skillId: 'elec_wiring', skillName: expect.any(String) });
  });
});

describe('who may see a photo', () => {
  test('the two people; an admin only while a dispute is open or its report waits, and every look is in the log', async () => {
    const b = await acceptedBooking(app, customer, worker);
    const [p, q] = [await add(worker, b._id), await add(customer, b._id)];
    for (const who of [customer, worker]) expect((await file(who, b._id, p._id)).status).toBe(200);
    expect(await AuditLog.countDocuments({ action: 'workphoto.viewed' })).toBe(0);
    expect(code(await file(admin, b._id, p._id))).toEqual([404, 'PHOTO_NOT_FOUND']);
    expect((await get(app, admin, `/api/admin/bookings/${b._id}`)).body.booking.workPhotos.map((x) => x.canSee)).toEqual([false, false]);
    expect((await file(stranger, b._id, p._id)).status).toBe(404);
    expect((await file(await makeWorker(app, { name: 'Kamran Ali (synthetic)' }), b._id, p._id)).status).toBe(404);
    expect((await file({}, b._id, p._id)).status).toBe(401);

    expect((await report(customer, b._id, p._id)).status).toBe(200);
    expect((await file(admin, b._id, p._id)).status).toBe(200);
    expect((await file(admin, b._id, q._id)).status).toBe(404);
    expect(await AuditLog.find({ action: 'workphoto.viewed' }).lean()).toMatchObject([{ actorRole: 'admin', details: { code: b.code, photo: p._id, why: 'report' } }]);
    expect((await decide(p._id, { decision: 'keep', note: 'Nobody can be seen.' })).status).toBe(200);
    expect((await file(admin, b._id, p._id)).status).toBe(404);

    await act(app, worker, b._id, 'confirm-done');
    await act(app, customer, b._id, 'contest-done', { reasonCode: 'work_not_done' });
    expect((await file(admin, b._id, q._id)).status).toBe(200);
    expect((await get(app, admin, `/api/admin/bookings/${b._id}`)).body.booking.workPhotos.map((x) => x.canSee)).toEqual([true, true]);
    await api(app, admin.cookie).patch(`/api/admin/bookings/${b._id}/dispute`).send({ decision: 'work_done', note: 'The photos show it.' });
    expect((await file(admin, b._id, q._id)).status).toBe(404);
  });
  test('a photo only through its own booking; never in a list, a public page or a notification', async () => {
    const b = await acceptedBooking(app, customer, worker);
    const other = await acceptedBooking(app, stranger, worker);
    const p = await add(worker, b._id);
    expect((await file(stranger, other._id, p._id)).status).toBe(404);
    expect((await file(worker, other._id, p._id)).status).toBe(404);
    const lists = [await get(app, customer, '/api/bookings/mine'), await get(app, worker, '/api/bookings/mine'), await get(app, admin, '/api/admin/bookings'), await get(app, customer, `/api/workers/${worker.code}`), await get(app, customer, '/api/notifications')];
    for (const res of lists) {
      expect(res.status).toBe(200);
      expect(res.text).not.toContain(p._id);
      expect(res.text).not.toContain('workPhotos');
    }
  });
});

describe('deleting', () => {
  const del = (who, id, photoId) => api(app, who.cookie).delete(`/api/bookings/${id}/photos/${photoId}`);
  test('the uploader: the bytes go, the facts stay, and the place is free again', async () => {
    const b = await acceptedBooking(app, customer, worker);
    const p = await add(worker, b._id);
    expect(code(await del(customer, b._id, p._id))).toEqual([403, 'WORK_PHOTO_NOT_YOURS']);
    expect((await del(stranger, b._id, p._id)).status).toBe(404);
    const res = await del(worker, b._id, p._id);
    expect(res.status).toBe(200);
    expect(res.body.booking.workPhotos).toMatchObject([{ _id: p._id, status: 'removed', removedBy: 'worker', removeReason: 'own', removedAt: expect.any(String), canSee: false, canDelete: false, canReport: false }]);
    expect(res.body.booking.photoActions.before.left).toBe(3);
    expect(await EvidenceFile.countDocuments()).toBe(0);
    expect((await WorkPhoto.findById(p._id).lean()).fileId).toBe(null);
    expect((await file(worker, b._id, p._id)).status).toBe(404);
    expect(code(await del(worker, b._id, p._id))).toEqual([409, 'WORK_PHOTO_GONE']);
    expect(await keysOf(b._id)).toEqual([`photo_added:${p._id}`, `photo_removed:${p._id}`]);
    expect(await checkOf(b._id)).toMatchObject({ state: 'sealed', problems: [] });
  });
  test('after "Work done" only within one hour; never while a dispute is open', async () => {
    const b = await acceptedBooking(app, customer, worker);
    const [p, q] = [await add(worker, b._id), await add(worker, b._id)];
    await act(app, worker, b._id, 'confirm-done');
    expect((await del(worker, b._id, p._id)).status).toBe(200);
    await WorkPhoto.collection.updateMany({}, { $set: { at: hours(-2) } });
    expect(code(await del(worker, b._id, q._id))).toEqual([400, 'WORK_PHOTO_DELETE_LATE']);
    await WorkPhoto.collection.updateMany({}, { $set: { at: new Date() } });
    await act(app, customer, b._id, 'contest-done', { reasonCode: 'work_not_done' });
    expect(code(await del(worker, b._id, q._id))).toEqual([400, 'DISPUTE_OPEN']);
  });
});

describe('reporting and the admin', () => {
  test('a report waits in the queue; "remove" deletes the photo, tells the uploader, and the record stays right', async () => {
    const b = await acceptedBooking(app, customer, worker);
    const p = await add(worker, b._id);
    expect(code(await report(customer, b._id, p._id, 'ugly'))).toEqual([400, 'WORK_PHOTO_REASON_INVALID']);
    expect((await report(stranger, b._id, p._id)).status).toBe(404);
    expect((await report(customer, b._id, p._id)).body.booking.workPhotos[0]).toMatchObject({ report: { status: 'waiting', mine: true }, canReport: false });
    expect((await get(app, worker, `/api/bookings/${b._id}`)).body.booking.workPhotos[0].report).toEqual({ status: 'waiting', mine: false });
    expect(code(await report(worker, b._id, p._id))).toEqual([409, 'WORK_PHOTO_REPORTED']);
    const queue = (await get(app, admin, '/api/admin/work-photos?status=reported')).body;
    expect(queue).toEqual({ items: [{ _id: p._id, booking: { _id: b._id, code: b.code, status: 'accepted' }, by: 'worker', stage: 'before', at: p.at, report: { by: 'customer', reason: 'person_visible', at: expect.any(String) } }], total: 1 });
    for (const who of [customer, worker]) expect((await get(app, who, '/api/admin/work-photos')).status).toBe(403);
    expect((await get(app, admin, '/api/admin/work-photos?status=all')).status).toBe(400);

    expect(code(await decide(p._id, { decision: 'hide', note: 'A person is visible.' }))).toEqual([400, 'WORK_PHOTO_DECISION_INVALID']);
    expect(code(await decide(p._id, { decision: 'remove', note: 'x' }))).toEqual([400, 'WRITTEN_REASON_REQUIRED']);
    const done = await decide(p._id, { decision: 'remove', note: 'A person is visible.' });
    expect([done.status, done.body]).toEqual([200, { photo: { _id: p._id, status: 'removed', report: 'removed' } }]);
    expect(code(await decide(p._id, { decision: 'keep', note: 'Changed my mind.' }))).toEqual([409, 'WORK_PHOTO_CHANGED']);
    expect((await get(app, admin, '/api/admin/work-photos')).body.total).toBe(0);
    expect(await EvidenceFile.countDocuments()).toBe(0);
    expect((await get(app, worker, `/api/bookings/${b._id}`)).body.booking.workPhotos[0]).toMatchObject({ status: 'removed', removedBy: 'admin', removeReason: 'person_visible' });
    expect(await Notification.find({ type: 'work_photo_removed' }).lean()).toMatchObject([{ params: { bookingCode: b.code, reasonCode: 'person_visible', note: 'A person is visible.' } }]);
    expect(String((await Notification.findOne({ type: 'work_photo_removed' }).lean()).user)).toBe(String(worker.user._id));
    expect((await AuditLog.find({ action: /^workphoto\./ }).sort({ seq: 1 }).lean()).map((l) => [l.action, l.details.photo, l.reason])).toEqual([['workphoto.reported', p._id, null], ['workphoto.removed', p._id, 'A person is visible.']]);
    expect(await checkOf(b._id)).toMatchObject({ state: 'sealed', problems: [] });
  });
  test('"keep": it stays, and it can be reported again; removing is possible while a dispute is open', async () => {
    const b = await acceptedBooking(app, customer, worker);
    const p = await add(worker, b._id);
    await report(customer, b._id, p._id);
    expect((await decide(p._id, { decision: 'keep', note: 'Only the work is visible.' })).body.photo).toEqual({ _id: p._id, status: 'kept', report: 'kept' });
    expect((await report(customer, b._id, p._id, 'other')).status).toBe(200);
    await act(app, worker, b._id, 'confirm-done');
    await act(app, customer, b._id, 'contest-done', { reasonCode: 'work_not_done' });
    expect((await decide(p._id, { decision: 'remove', note: 'A paper is visible.' })).status).toBe(200);
    expect((await decide(String(new mongoose.Types.ObjectId()), { decision: 'keep', note: 'No such photo.' })).status).toBe(404);
  });
});

describe('the daily job', () => {
  test('photos are deleted 180 days after the booking closed, sealed as a step of the server; never while a dispute is open', async () => {
    const b = await completedBooking(app, customer, worker);
    const p = await add(worker, b._id, { stage: 'after' });
    const open = await acceptedBooking(app, customer, worker);
    await act(app, worker, open._id, 'cancel', { reason: 'cannot_come' });
    await act(app, worker, open._id, 'dispute', { reasonCode: 'not_my_fault', note: '' });
    await WorkPhoto.collection.insertOne({ ...(await WorkPhoto.findById(p._id).lean()), _id: new mongoose.Types.ObjectId(), booking: new mongoose.Types.ObjectId(open._id) });
    expect(await cleanUpPhotos({ now: hours(24 * WORK_RECORD.KEEP_DAYS - 1) })).toEqual({ expired: 0, cleaned: 0 });
    expect(await cleanUpPhotos({ now: hours(24 * WORK_RECORD.KEEP_DAYS + 1) })).toEqual({ expired: 1, cleaned: 0 });
    expect((await get(app, worker, `/api/bookings/${b._id}`)).body.booking.workPhotos).toMatchObject([{ status: 'expired', removedBy: 'system', removeReason: 'time_over' }]);
    expect(await keysOf(b._id)).toContain(`photo_expired:${p._id}`);
    // eventAt: when the step happened; sealedAt: when the server really made the entry
    const { eventAt, sealedAt } = await WorkRecordEntry.findOne({ key: `photo_expired:${p._id}` }).lean();
    expect([eventAt > hours(24 * WORK_RECORD.KEEP_DAYS), Math.abs(sealedAt - Date.now()) < 60000]).toEqual([true, true]);
    expect(await checkOf(b._id, hours(24 * WORK_RECORD.KEEP_DAYS + 2))).toMatchObject({ state: 'sealed' });
    expect(await EvidenceFile.countDocuments()).toBe(0);
  });
  test('bytes left behind by a crash are removed; a proof photo and a fresh upload are never touched', async () => {
    const b = await acceptedBooking(app, customer, worker);
    const p = await add(worker, b._id);
    await WorkPhoto.collection.updateOne({ _id: new mongoose.Types.ObjectId(p._id) }, { $set: { status: 'removed', removedAt: new Date(), removedBy: 'worker', removeReason: 'own' } });
    let ago = 7200;
    const old = (use) => EvidenceFile.collection.insertOne({ _id: mongoose.Types.ObjectId.createFromTime(Math.floor(Date.now() / 1000) - (ago += 1)), data: Buffer.from('x'), contentType: 'image/webp', size: 1, ...(use ? { use } : {}) });
    const [proof, lost] = [await old(null), await old('work_photo')];
    const fresh = await EvidenceFile.create({ data: Buffer.from('y'), contentType: 'image/webp', size: 1, use: 'work_photo' });
    const kept = await add(customer, b._id);
    expect(await cleanUpPhotos({ now: new Date() })).toEqual({ expired: 0, cleaned: 2 });
    const left = (await EvidenceFile.find().select('_id').lean()).map((f) => String(f._id));
    expect(left.sort()).toEqual([String(proof.insertedId), String(fresh._id), String((await WorkPhoto.findById(kept._id).lean()).fileId)].sort());
    expect(left).not.toContain(String(lost.insertedId));
  });
});

test('changed bytes, a changed label and a photo that is gone are found', async () => {
  const b = await acceptedBooking(app, customer, worker);
  const p = await add(worker, b._id);
  const _id = new mongoose.Types.ObjectId(p._id);
  const doc = await WorkPhoto.findById(p._id).lean();
  const other = await sharp(await png(5)).webp().toBuffer();
  const before = await EvidenceFile.findById(doc.fileId).lean();
  await EvidenceFile.collection.updateOne({ _id: doc.fileId }, { $set: { data: other } });
  expect((await checkOf(b._id)).problems).toEqual([{ code: 'photo_changed', n: 1, key: `photo_added:${p._id}`, part: 'photo' }]);
  await EvidenceFile.collection.updateOne({ _id: doc.fileId }, { $set: { data: before.data } });
  await WorkPhoto.collection.updateOne({ _id }, { $set: { stage: 'after' } });
  expect((await checkOf(b._id)).problems).toMatchObject([{ code: 'photo_label' }]);
  await WorkPhoto.collection.deleteOne({ _id });
  expect((await checkOf(b._id)).problems).toMatchObject([{ code: 'photo_missing' }]);
  await rawBooking(b._id, { $set: { status: 'accepted' } });
});
