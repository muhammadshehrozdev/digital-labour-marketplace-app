// Module 9: recordings of a case and what an open case changes for the photos. Synthetic sound: only the first bytes of each file type.
import { describe, test, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import request from 'supertest';
import AuditLog from '../../models/AuditLog.js';
import DisputeCase from '../../models/DisputeCase.js';
import EvidenceFile from '../../models/EvidenceFile.js';
import WorkPhoto from '../../models/WorkPhoto.js';
import { createApp } from '../../app.js';
import { DISPUTES } from '../../config/disputes.js';
import { cleanUpRecordings } from '../../services/dispute/recordings.js';
import { cleanUpPhotos } from '../../services/record/photos.js';
import { startTestDb, stopTestDb } from '../helpers/testDb.js';
import { completedBooking, makeAdmin, makeCustomer, makeWorker, shiftBooking } from '../helpers/module4.js';
import { ORIGIN, api } from '../helpers/api.js';
import { jpeg } from '../helpers/images.js';
import { get, post } from '../helpers/module8.js';
import { adminCase, adminPost, answer, caseCheck, decide, newCase, rawCase, readCase } from '../helpers/module9.js';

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
beforeEach(async () => { for (const M of [AuditLog, DisputeCase, EvidenceFile, WorkPhoto]) await M.collection.deleteMany({}); });
afterEach(() => vi.restoreAllMocks());

const HOUR = 3600000;
const pad = (n = 400) => Buffer.alloc(n, 7);
const webm = (type = 'webm') => Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0xf2, 0x81, 0x04, 0x42, 0xf3, 0x81, 0x08, 0x42, 0x82, 0x84]), Buffer.from(type), Buffer.from([0x42, 0x87, 0x81, 0x04, 0x42, 0x85, 0x81, 0x02]), pad()]);
const mp4 = (brand) => Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from(`ftyp${brand}`), Buffer.from([0, 0, 0, 0]), Buffer.from(`${brand}mp42`), pad()]);
const ogg = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(24), Buffer.from('OpusHead'), pad()]);

const upload = (who, id, { bytes = webm(), target = 'statement', seconds = '12.4', consent = 'true', field = 'recording' } = {}) => {
  const req = request(app).post(`/api/cases/${id}/recordings`).set('Origin', ORIGIN).set('Cookie', who.cookie ?? '');
  for (const [k, v] of Object.entries({ for: target, seconds, consent })) if (v !== null) req.field(k, v);
  return bytes ? req.attach(field, bytes, { filename: 'voice.webm', contentType: 'image/png' }) : req;
};
const hear = (who, id, rid) => get(app, who, `/api/cases/${id}/recordings/${rid}/file`);
const code = (res) => [res.status, res.body.code];
async function ownCase() {
  [customer] = [await makeCustomer(app)]; // a customer can send ten requests a day
  const w = await makeWorker(app);
  const b = await completedBooking(app, customer, w);
  return { w, b, c: await newCase(app, customer, b._id) };
}
const caseOf = async () => { const { c } = await ownCase(); return { ...c, speaker: customer }; };

describe('recordings', () => {
  test('the speaker and, while the case is open, an admin hear it; nobody else; every listening of an admin is in the log', async () => {
    const { w, c } = await ownCase();
    const res = await upload(customer, c._id);
    expect(res.status).toBe(201);
    const recording = res.body.case.statement.recording;
    expect(recording).toEqual({ _id: expect.any(String), status: 'kept', seconds: 12, at: expect.any(String) });
    expect(res.body.case.actions.record).toEqual([]); // one for each statement

    const own = await hear(customer, c._id, recording._id);
    expect([own.status, own.headers['content-type'], own.headers['cache-control'], own.headers['x-content-type-options']]).toEqual([200, 'audio/webm', 'private, no-store', 'nosniff']);
    expect(Buffer.compare(own.body, webm())).toBe(0);
    expect(code(await hear(w, c._id, recording._id))).toEqual([404, 'CASE_RECORDING_NOT_FOUND']);
    expect(code(await hear(worker, c._id, recording._id))).toEqual([404, 'CASE_NOT_FOUND']);
    expect(JSON.stringify((await readCase(app, w, c._id)).body)).not.toContain(recording._id); // the other person does not learn of it
    expect((await hear(admin, c._id, recording._id)).status).toBe(200);
    expect((await AuditLog.find({ action: 'case.recording_heard' }).lean()).map((l) => l.details)).toEqual([{ code: c.code, booking: c.booking.code, kind: 'quality', recording: recording._id, by: 'customer' }]);
    expect((await adminCase(app, admin, c._id)).body.case.statement.recording).toMatchObject({ canHear: true, seconds: 12 });

    await answer(app, w, c._id, { text: 'x' });
    await decide(app, admin, c._id, { decision: 'cannot_say' });
    expect((await hear(admin, c._id, recording._id)).status).toBe(404); // the case is closed
    expect((await hear(customer, c._id, recording._id)).status).toBe(200);
    expect(code(await api(app, customer.cookie).delete(`/api/cases/${c._id}/recordings/${recording._id}`))).toEqual([409, 'CASE_CLOSED']);
    expect(await caseCheck(c._id)).toMatchObject({ state: 'sealed', count: 4 });
  });
  test('an answer and a reply can have one each; only for what one has said oneself; within 30 minutes', async () => {
    const { w, c } = await ownCase();
    expect(code(await upload(w, c._id))).toEqual([400, 'CASE_RECORDING_NOT_NOW']); // he has not answered
    await answer(app, w, c._id, { stance: 'agree' });
    expect((await upload(w, c._id)).body.case.answer.recording.status).toBe('kept');
    expect(code(await upload(w, c._id))).toEqual([409, 'CASE_RECORDING_EXISTS']);
    const q = (await adminPost(app, admin, c._id, 'questions', { to: 'worker', code: 'when' })).body.case.questions[0];
    expect(code(await upload(w, c._id, { target: q._id }))).toEqual([400, 'CASE_RECORDING_NOT_NOW']);
    await post(app, w, `/api/cases/${c._id}/questions/${q._id}/reply`, { text: 'on Monday' });
    expect(code(await upload(customer, c._id, { target: q._id }))).toEqual([404, 'CASE_QUESTION_NOT_FOUND']);
    expect((await upload(w, c._id, { target: q._id })).body.case.questions[0].reply.recording.seconds).toBe(12);
    await rawCase(c._id, { 'statement.at': new Date(Date.now() - 31 * 60000) });
    expect(code(await upload(customer, c._id))).toEqual([400, 'CASE_RECORDING_NOT_NOW']);
  });
  test('the real type comes from the bytes: sound in webm, ogg and mp4 is stored as sound; everything else is refused', async () => {
    for (const [bytes, type] of [[webm(), 'audio/webm'], [ogg, 'audio/ogg'], [mp4('M4A '), 'audio/mp4'], [mp4('isom'), 'audio/mp4']]) {
      const c = await caseOf();
      expect((await upload(customer, c._id, { bytes })).status, type).toBe(201);
      expect((await DisputeCase.findById(c._id).lean()).statement.recording.type).toBe(type);
    }
    const c = await caseOf();
    for (const bytes of [await jpeg(1), Buffer.from('just text, no sound at all, only words'), webm('matroska'), Buffer.from('<script>alert(1)</script>')]) expect(code(await upload(customer, c._id, { bytes }))).toEqual([400, 'CASE_RECORDING_TYPE']);
    expect(await EvidenceFile.countDocuments()).toBe(4);
  });
  test('size, length, consent, the field, the space', async () => {
    const c = await caseOf();
    expect(code(await upload(customer, c._id, { bytes: Buffer.concat([webm(), Buffer.alloc(DISPUTES.RECORDING_MAX_BYTES)]) }))).toEqual([413, 'CASE_RECORDING_TOO_LARGE']);
    for (const seconds of ['61', '-1', 'abc', null]) expect(code(await upload(customer, c._id, { seconds }))).toEqual([400, 'CASE_RECORDING_LENGTH']);
    expect(code(await upload(customer, c._id, { consent: 'false' }))).toEqual([400, 'CONSENT_REQUIRED']);
    expect(code(await upload(customer, c._id, { target: 'answer' }))).toEqual([400, 'CASE_RECORDING_FOR']);
    expect(code(await upload(customer, c._id, { bytes: null }))).toEqual([400, 'CASE_RECORDING_REQUIRED']);
    expect(code(await upload(customer, c._id, { field: 'image' }))).toEqual([400, 'CASE_RECORDING_REQUIRED']);
    expect((await upload(admin, c._id)).status).toBe(403);
    vi.spyOn(EvidenceFile, 'aggregate').mockResolvedValue([{ bytes: DISPUTES.RECORDING_SPACE_MB * 1024 * 1024 - 10, count: 1 }]);
    expect(code(await upload(customer, c._id))).toEqual([409, 'CASE_RECORDING_SPACE_FULL']);
    expect(await EvidenceFile.countDocuments()).toBe(0);
  });
  test('the speaker deletes it while the case is open: the sound goes, the facts stay, the record is not "changed"', async () => {
    const { w, c } = await ownCase();
    const rid = (await upload(customer, c._id)).body.case.statement.recording._id;
    const path = `/api/cases/${c._id}/recordings/${rid}`;
    expect(code(await api(app, w.cookie).delete(path))).toEqual([404, 'CASE_RECORDING_NOT_FOUND']);
    expect((await api(app, admin.cookie).delete(path)).status).toBe(403);
    expect((await api(app, customer.cookie).delete(path)).body.case.statement.recording).toMatchObject({ status: 'deleted' });
    expect([await EvidenceFile.countDocuments(), (await hear(customer, c._id, rid)).status, (await hear(admin, c._id, rid)).status]).toEqual([0, 404, 404]);
    expect((await DisputeCase.findById(c._id).lean()).statement.recording).toMatchObject({ fileId: null, removedBy: 'customer', sha256: expect.any(String), size: webm().length });
    expect(code(await api(app, customer.cookie).delete(path))).toEqual([409, 'CASE_RECORDING_GONE']);
    expect(code(await upload(customer, c._id))).toEqual([409, 'CASE_RECORDING_EXISTS']); // one for each statement, also after deleting it
    expect(await caseCheck(c._id)).toMatchObject({ state: 'sealed', problems: [] });
  });
  test('another sound in the place of the stored one: the check says "changed"', async () => {
    const c = await caseOf();
    await upload(customer, c._id);
    await EvidenceFile.collection.updateMany({}, { $set: { data: ogg } });
    expect((await caseCheck(c._id)).problems.map((p) => p.code)).toEqual(['recording_changed']);
  });
  test('the daily job: 180 days after the end the sound goes; sound without a case goes after an hour; photos and proofs are never touched', async () => {
    const [open, closed] = [await caseOf(), await caseOf()];
    for (const c of [open, closed]) expect((await upload(c.speaker, c._id)).status).toBe(201);
    await post(app, closed.speaker, `/api/cases/${closed._id}/withdraw`, {});
    const now = new Date();
    const later = (days, more = 0) => new Date(now.getTime() + days * 24 * HOUR + more);
    await EvidenceFile.create({ data: pad(), contentType: 'image/webp', size: 400 }, { data: pad(), contentType: 'image/webp', size: 400, use: 'work_photo' });
    const lost = await EvidenceFile.create({ data: pad(), contentType: 'audio/webm', size: 400, use: 'case_recording' });
    expect(await cleanUpRecordings({ now })).toEqual({ expired: 0, cleaned: 0 }); // the lost one is too young
    expect(await cleanUpRecordings({ now: later(0, 2 * HOUR) })).toEqual({ expired: 0, cleaned: 1 });
    expect(await EvidenceFile.exists({ _id: lost._id })).toBeNull();
    expect(await cleanUpRecordings({ now: later(DISPUTES.RECORDING_KEEP_DAYS, -HOUR) })).toEqual({ expired: 0, cleaned: 0 });
    expect(await cleanUpRecordings({ now: later(DISPUTES.RECORDING_KEEP_DAYS, HOUR) })).toEqual({ expired: 1, cleaned: 0 });
    expect((await DisputeCase.findById(closed._id).lean()).statement.recording).toMatchObject({ status: 'deleted', removedBy: 'system', fileId: null });
    expect((await DisputeCase.findById(open._id).lean()).statement.recording.status).toBe('kept');
    expect(await EvidenceFile.countDocuments({ use: 'case_recording' })).toBe(1);
    expect(await EvidenceFile.countDocuments({ contentType: 'image/webp' })).toBe(2);
    expect(await caseCheck(closed._id)).toMatchObject({ state: 'sealed' });
  });
  test('the bytes are gone before the case knows it: no crash, the job tidies up', async () => {
    const c = await caseOf();
    const rid = (await upload(customer, c._id)).body.case.statement.recording._id;
    await EvidenceFile.deleteMany({});
    expect((await hear(customer, c._id, rid)).status).toBe(404);
    expect((await caseCheck(c._id)).problems.map((p) => p.code)).toEqual(['recording_missing']);
  });
});

describe('photos while a case is open', () => {
  test('"after" photos late, an admin sees them (logged), nobody deletes them, the time limit waits; all as before when the case is closed', async () => {
    customer = await makeCustomer(app);
    const w = await makeWorker(app);
    const b = await completedBooking(app, customer, w);
    await shiftBooking(b._id, 24 * 5);
    const image = await jpeg(1);
    const send = (who, stage = 'after') => request(app).post(`/api/bookings/${b._id}/photos`).set('Origin', ORIGIN).set('Cookie', who.cookie).field('stage', stage).field('consent', 'true').attach('image', image, 'p.png');
    expect(code(await send(w))).toEqual([400, 'WORK_PHOTO_NOT_NOW']);
    const c = await newCase(app, customer, b._id);
    const res = await send(w);
    expect(res.status).toBe(201);
    const photo = res.body.booking.workPhotos[0];
    expect([photo.canDelete, res.body.booking.photoActions.after.add, res.body.booking.photoActions.before.add]).toEqual([false, true, false]);
    const path = `/api/bookings/${b._id}/photos/${photo._id}`;
    expect(code(await api(app, w.cookie).delete(path))).toEqual([400, 'DISPUTE_OPEN']);
    expect((await get(app, admin, `${path}/file`)).status).toBe(200);
    expect((await AuditLog.findOne({ action: 'workphoto.viewed' }).lean()).details.why).toBe('case');
    const recordOf = async (who) => (await get(app, who, `/api/bookings/${b._id}/record`)).body.record.photos[0];
    expect([(await recordOf(admin)).canSee, (await recordOf(w)).canDelete]).toEqual([true, false]); // the record page shows the same
    const late = new Date(Date.now() + 1000 * 24 * HOUR);
    expect((await cleanUpPhotos({ now: late })).expired).toBe(0);
    await post(app, customer, `/api/cases/${c._id}/withdraw`, {});
    expect((await get(app, admin, `${path}/file`)).status).toBe(404);
    expect((await cleanUpPhotos({ now: late })).expired).toBe(1);
  });
});
