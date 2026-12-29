// Module 8, the API: the agreement on the booking, the record page, the public receipt check, the admin pages, the checkpoint and the
// command-line check. Synthetic accounts, in-memory MongoDB.
import { describe, test, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import mongoose from 'mongoose';
import AuditLog from '../../models/AuditLog.js';
import Booking from '../../models/Booking.js';
import EvidenceFile from '../../models/EvidenceFile.js';
import RecordCheck from '../../models/RecordCheck.js';
import WorkPhoto from '../../models/WorkPhoto.js';
import WorkRecordEntry from '../../models/WorkRecordEntry.js';
import { createApp } from '../../app.js';
import { runRecordCheck } from '../../services/record/daily.js';
import { pktDate } from '../../services/booking/schedule.js';
import { GENESIS_HASH, computeHash } from '../../services/auditChain.js';
import { startTestDb, stopTestDb } from '../helpers/testDb.js';
import { api } from '../helpers/api.js';
import { jpeg } from '../helpers/images.js';
import { acceptedBooking, act, allKeys, completedBooking, makeAdmin, makeCustomer, makeWorker, request } from '../helpers/module4.js';
import { OFFER, agree, codeOf, get, post, propose, rawBooking, rawEntry, soon } from '../helpers/module8.js';

let app;
let admin;
let worker;
let customer;
let stranger;
const KEY = process.env.SEAL_KEY;
beforeAll(async () => {
  await startTestDb();
  app = createApp();
  [admin, worker, customer, stranger] = [await makeAdmin(app), await makeWorker(app, { whatsapp: '03215550099' }), await makeCustomer(app), await makeCustomer(app, { name: 'Other Person (synthetic)' })];
}, 120000);
afterAll(stopTestDb);
beforeEach(async () => { for (const M of [AuditLog, Booking, EvidenceFile, RecordCheck, WorkPhoto, WorkRecordEntry]) await M.collection.deleteMany({}); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); process.env.SEAL_KEY = KEY; });

const ok = (res, status = 200) => { if (res.status !== status) throw new Error(`${res.status} ${JSON.stringify(res.body)}`); return res.body; };
const agreed = async (extra = {}) => {
  const b = await request(app, customer, worker, { offer: OFFER, ...extra });
  ok(await act(app, worker, b._id, 'accept'));
  ok(await agree(app, worker, b._id, 1));
  return b;
};
const record = async (who, id) => ok(await get(app, who, `/api/bookings/${id}/record`)).record;
const check = (body) => api(app).post('/api/records/check').send(body); // no login
const addPhoto = async (who, id, seed) => ok(await api(app, who.cookie).post(`/api/bookings/${id}/photos`).field('stage', 'before').field('consent', 'true').attach('image', await jpeg(seed), 'x.jpg'), 201).booking.workPhotos.at(-1);
const code = (res) => [res.status, res.body.code];
// a step is "waiting" in its first minute: look two minutes later (only Date is moved, never a timer)
const later = () => { vi.useFakeTimers({ toFake: ['Date'], now: soon() }); };

describe('the agreement on the booking', () => {
  test('nothing agreed: null; then the newest agreed version, its parts without ids, and the time of its seal', async () => {
    const b = await request(app, customer, worker, { offer: OFFER });
    const before = ok(await get(app, customer, `/api/bookings/${b._id}`)).booking;
    expect([before.agreement, before.record]).toEqual([null, { entries: 1, photoKeepDays: 180 }]);
    ok(await act(app, worker, b._id, 'accept'));
    ok(await agree(app, worker, b._id, 1));
    ok(await propose(app, worker, b._id, { amount: 3000, baseVersion: 1 }));
    const { agreement, record: count } = ok(await get(app, worker, `/api/bookings/${b._id}`)).booking;
    expect(count).toEqual({ entries: 3, photoKeepDays: 180 });
    expect(agreement).toEqual({
      version: 1, agreedAt: expect.any(String), offeredBy: 'customer', agreedBy: 'worker', sealedAt: expect.any(String),
      people: { customer: { name: 'Sara K.' }, worker: { name: 'Bilal Ahmed (synthetic)', workerId: worker.code } },
      work: { skillId: 'elec_wiring', skillName: expect.any(String), category: 'electrical_solar', taskType: null, jobCode: null, description: 'Two sockets do not work.' },
      when: { day: expect.any(String), slot: 'morning', duration: 'few_hours' }, place: { city: 'Islamabad', area: 'G-9 Markaz' },
      price: expect.objectContaining({ amount: 2500, unit: 'job' }), conditions: expect.objectContaining({ materials: null }),
    });
    expect(ok(await get(app, admin, `/api/admin/bookings/${b._id}`)).booking.agreement).toMatchObject({ version: 1 });
  });
  test('without a seal the time is null; the old answer of "agree" has every field it had', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    process.env.SEAL_KEY = '';
    const b = await request(app, customer, worker, { offer: OFFER });
    ok(await act(app, worker, b._id, 'accept'));
    const { booking } = ok(await agree(app, worker, b._id, 1));
    expect(booking.agreement).toMatchObject({ version: 1, sealedAt: null });
    expect(booking.terms.status).toBe('agreed');
  });
});

describe('the work record page', () => {
  test('both people and an admin; a receipt only for the two; nobody else', async () => {
    const b = await agreed();
    const p = await addPhoto(worker, b._id, 11);
    const paid = async (i, answer, body) => {
      const p2 = ok(await post(app, customer, `/api/bookings/${b._id}/payments`, { kind: 'final', amount: 2500, method: 'cash', paidOn: pktDate(new Date()) }), 201).booking.payments[i];
      ok(await post(app, worker, `/api/bookings/${b._id}/payments/${p2._id}/${answer}`, body));
      return p2;
    };
    const [pay, second] = [await paid(0, 'confirm', {}), await paid(1, 'dispute', { reason: 'wrong_amount', note: 'private words' })];
    const r = await record(customer, b._id);
    expect(r).toMatchObject({ code: b.code, startedAt: expect.any(String), booking: { _id: b._id, status: 'accepted', skillId: 'elec_wiring' }, check: { state: 'sealed', problems: [], waiting: [], before: [] } });
    expect(r.entries.map((e) => [e.n, e.key, e.kind, e.sealed])).toEqual([[1, 'offer:1', 'offer', true], [2, 'agreement:1', 'agreement', true], [3, `photo_added:${p._id}`, 'photo_added', true], [4, `payment:${pay._id}:confirmed`, 'payment', true], [5, `payment:${second._id}:disputed`, 'payment', true]]);
    expect(r.entries[1]).toMatchObject({ eventAt: expect.any(String), sealedAt: expect.any(String), code: expect.stringMatching(/^([0-9A-Z]{4}-){4}[0-9A-Z]{4}$/), content: { price: { amount: 2500 }, people: { customer: { name: 'Sara K.' } } } });
    expect(r.photos).toMatchObject([{ _id: p._id, stage: 'before', canSee: true }]);
    expect(r.payments).toEqual([{ _id: pay._id, kind: 'final', amount: 2500, method: 'cash', paidOn: pay.paidOn, recordedBy: 'customer', status: 'confirmed', respondedAt: expect.any(String), disputeReason: null }, expect.objectContaining({ _id: second._id, status: 'disputed', disputeReason: 'wrong_amount' })]);
    expect(r.receipt).toEqual({ text: expect.stringMatching(new RegExp(`^${b.code}\\.5\\.`)), n: 5, code: r.entries[4].code });
    expect((await record(worker, b._id)).receipt.text).toBe(r.receipt.text);
    const forAdmin = await record(admin, b._id);
    expect(forAdmin.receipt).toBe(null);
    expect(forAdmin.photos[0].canSee).toBe(false);
    expect((await get(app, stranger, `/api/bookings/${b._id}/record`)).status).toBe(404);
    expect((await get(app, {}, `/api/bookings/${b._id}/record`)).status).toBe(401);
    // privacy
    for (const answer of [r, forAdmin]) {
      const keys = allKeys(answer);
      for (const k of ['id', 'phone', 'email', 'cnicNumber', 'budget', 'salt', 'prev', 'sig', 'keyId', 'sha256', 'fileId', 'register', 'note']) expect(keys.has(k) && k !== 'note', k).toBe(false);
      const text = JSON.stringify(answer);
      for (const secret of [customer.phone, worker.phone, '03215550099', '@example.com', 'private words', 'Sara Khan', customer.user._id, worker.user._id]) expect(text).not.toContain(secret);
    }
  });
  test('a booking without any step: an empty record', async () => {
    const b = await acceptedBooking(app, customer, worker);
    expect(await record(worker, b._id)).toMatchObject({ entries: [], receipt: null, check: { state: 'none' } });
  });
  test('damaged data never breaks the page', async () => {
    const b = await agreed();
    await rawEntry({ booking: b.code, n: 2 }, { $set: { content: 'x', parts: null, eventAt: 'never', salt: 5 } });
    await rawEntry({ booking: b.code, n: 1 }, { $set: { content: { price: null }, entryHash: 7 } });
    expect(await record(customer, b._id)).toMatchObject({ check: { state: 'changed' }, receipt: null });
  });
  test('damaged data in the booking: the page and the receipt check say "changed", never an error', async () => {
    const b = await agreed();
    const { receipt } = await record(customer, b._id);
    await rawBooking(b._id, { $set: { payments: {} } });
    expect(await record(customer, b._id)).toMatchObject({ check: { state: 'changed', problems: [{ code: 'booking_differs' }] }, payments: [], receipt: null });
    expect((await check({ receipt: receipt.text })).body).toEqual({ result: 'problem' });
  });
});

describe('the receipt check (public)', () => {
  test('match, newer, incomplete; only the kind and the date of the step', async () => {
    const b = await agreed();
    const { receipt } = await record(customer, b._id);
    const first = await check({ receipt: receipt.text });
    expect([first.status, first.body]).toEqual([200, { result: 'match', kind: 'agreement', eventAt: expect.any(String), newer: 0, incomplete: false }]);
    expect(first.headers['cache-control']).toBe('no-store');
    ok(await act(app, worker, b._id, 'confirm-done'));
    expect((await check({ receipt: receipt.text })).body).toMatchObject({ result: 'match', newer: 1, incomplete: false });
    await WorkRecordEntry.collection.updateOne({ booking: b.code, n: 3 }, { $set: { sig: null, keyId: null } });
    later();
    expect((await check({ receipt: receipt.text })).body).toMatchObject({ result: 'match', newer: 1, incomplete: true });
  });
  test('typed codes from paper: match or cannot say, never more', async () => {
    const b = await agreed();
    const { receipt } = await record(worker, b._id);
    const typed = { booking: b.code, n: receipt.n, code: receipt.code };
    expect((await check(typed)).body).toEqual({ result: 'match', kind: 'agreement', eventAt: expect.any(String), newer: 0, incomplete: false });
    expect((await check({ ...typed, booking: ` ${b.code.toLowerCase()} `, code: receipt.code.toLowerCase().replaceAll('-', ' ') })).body.result).toBe('match');
    for (const wrong of [{ n: 1 }, { booking: 'BK-2026-999999' }, { code: `${receipt.code.slice(0, -1)}${receipt.code.endsWith('A') ? 'B' : 'A'}` }]) expect((await check({ ...typed, ...wrong })).body).toEqual({ result: 'cannot_say' });
  });
  test('a wrong code is answered before anything of the booking is read, so its time says nothing', async () => {
    const b = await agreed();
    const { receipt } = await record(worker, b._id);
    const read = [vi.spyOn(WorkPhoto, 'find'), vi.spyOn(Booking, 'find')];
    expect((await check({ booking: b.code, n: receipt.n, code: 'A'.repeat(20) })).body).toEqual({ result: 'cannot_say' });
    for (const spy of read) expect(spy).not.toHaveBeenCalled();
    expect((await check({ booking: b.code, n: receipt.n, code: receipt.code })).body.result).toBe('match');
  });
  test('a raw edit of the price, of a waiting offer, of an entry or of a photo: a problem everywhere, and no new receipt', async () => {
    const edits = {
      price: [(b) => rawBooking(b._id, { $set: { 'terms.agreed.amount': 1 } }), { code: 'booking_differs', part: 'price' }],
      entry: [(b) => rawEntry({ booking: b.code, n: 2 }, { $set: { 'content.price.amount': 1 } }), { code: 'part_changed', part: 'price' }],
      photo: [async () => EvidenceFile.collection.updateOne({}, { $set: { data: Buffer.from('other') } }), { code: 'photo_changed' }],
      offer: [(b) => rawEntry({ booking: b.code, n: 1 }, { $set: { 'content.price.amount': 1 } }), { code: 'part_changed', n: 1 }],
    };
    for (const [name, [edit, problem]] of Object.entries(edits)) {
      const b = await agreed();
      await addPhoto(worker, b._id, 20);
      const { receipt } = await record(customer, b._id);
      await edit(b);
      const r = await record(customer, b._id);
      expect(r.check, name).toMatchObject({ state: 'changed', problems: expect.arrayContaining([expect.objectContaining(problem)]) });
      expect(r.receipt, name).toBe(null);
      expect((await check({ receipt: receipt.text })).body, name).toEqual({ result: 'problem' });
      expect((await check({ booking: b.code, n: receipt.n, code: receipt.code })).body, name).toEqual({ result: 'cannot_say' });
      expect(ok(await get(app, admin, '/api/admin/records/check')).found, name).toMatchObject([{ booking: b.code, state: 'changed' }]);
      for (const M of [AuditLog, Booking, EvidenceFile, WorkPhoto, WorkRecordEntry]) await M.collection.deleteMany({});
    }
  });
  test('the whole booking is gone: a signed receipt is a problem, never "not found"', async () => {
    const b = await agreed();
    const { receipt } = await record(customer, b._id);
    for (const M of [Booking, WorkRecordEntry]) await M.collection.deleteMany({});
    expect((await check({ receipt: receipt.text })).body).toEqual({ result: 'problem' });
  });
  test('an invented or damaged receipt is not ours; a wrong body is refused', async () => {
    const b = await agreed();
    const { receipt } = await record(customer, b._id);
    const parts = receipt.text.split('.');
    for (const text of [receipt.text.slice(0, -4), receipt.text.replace(parts[1], '1'), 'hello', [...parts.slice(0, 6), 'A'.repeat(86)].join('.'), '\u0000'.repeat(50)]) expect((await check({ receipt: text })).body, text).toEqual({ result: 'not_ours' });
    for (const body of [{}, { receipt: 5 }, { receipt: 'x'.repeat(401) }, { receipt: { $ne: 1 } }, { booking: b.code }, { receipt: receipt.text, n: 1 }, { booking: b.code, n: 1.5, code: 'x' }, { booking: { $gt: '' }, n: 1, code: 'x' }]) expect((await check(body)).status, JSON.stringify(body).slice(0, 60)).toBe(400);
    expect(code(await check({}))).toEqual([400, 'RECEIPT_REQUIRED']);
  });
});

describe('the admin pages', () => {
  test('only for admins', async () => {
    for (const url of ['/api/admin/records', '/api/admin/records/check', '/api/admin/records/checkpoint']) {
      for (const who of [customer, worker]) expect((await get(app, who, url)).status).toBe(403);
      expect((await get(app, {}, url)).status).toBe(401);
    }
    expect((await post(app, customer, '/api/admin/records/checkpoint/check', { file: {} })).status).toBe(403);
  });
  test('the overview: key, last daily check, entries, unsigned ones, space, waiting reports', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const b = await agreed();
    const p = await addPhoto(worker, b._id, 31);
    ok(await post(app, customer, `/api/bookings/${b._id}/photos/${p._id}/report`, { reason: 'other' }));
    process.env.SEAL_KEY = 'wrong';
    ok(await act(app, worker, b._id, 'confirm-done'));
    process.env.SEAL_KEY = KEY;
    expect(ok(await get(app, admin, '/api/admin/records'))).toEqual({
      key: { state: 'ok', keyId: expect.stringMatching(/^[0-9a-f]{8}$/) }, startedAt: expect.any(String), lastCheck: null, entries: 4, unsigned: 1, space: { bytes: expect.any(Number), count: 1, limit: 300 * 1024 * 1024 }, reportsWaiting: 1,
    });
    await runRecordCheck({ now: soon() });
    expect(ok(await get(app, admin, '/api/admin/records')).lastCheck).toMatchObject({ checked: 1, finished: true, states: { incomplete: 1 }, log: { ok: true }, found: [{ booking: b.code, bookingId: b._id, state: 'incomplete', problems: [{ code: 'not_sealed', n: 4, key: 'work_done:worker' }] }] });
    process.env.SEAL_KEY = '';
    expect(ok(await get(app, admin, '/api/admin/records')).key).toEqual({ state: 'missing', keyId: null });
    expect(JSON.stringify(ok(await get(app, admin, '/api/admin/records')))).not.toContain(KEY);
  });
  test('"Check now" in pages; the log is checked with the first page only', async () => {
    const list = [await completedBooking(app, customer, worker), await completedBooking(app, customer, worker)];
    await rawBooking(list[1]._id, { $set: { outcome: 'closed_no_fault' } });
    const page = ok(await get(app, admin, '/api/admin/records/check'));
    expect(page).toMatchObject({ checked: 2, states: { sealed: 1, changed: 1 }, next: null, log: { ok: true }, found: [{ booking: list[1].code, bookingId: list[1]._id, problems: [{ code: 'booking_differs', key: 'closed', part: 'result' }] }] });
    expect(ok(await get(app, admin, `/api/admin/records/check?after=${list[0].code}`))).toMatchObject({ checked: 1, log: null });
    expect((await get(app, admin, '/api/admin/records/check?after[$gt]=')).status).toBe(400);
  });
  test('a problem stays on the page while the daily check goes on with other bookings', async () => {
    const list = [await completedBooking(app, customer, worker), await completedBooking(app, customer, worker), await completedBooking(app, customer, worker)];
    await rawBooking(list[0]._id, { $set: { outcome: 'closed_no_fault' } });
    const last = async () => ok(await get(app, admin, '/api/admin/records')).lastCheck;
    await runRecordCheck({ now: soon(), budgetMs: 0, page: 1 }); // the time is over after the first booking
    expect(await last()).toMatchObject({ checked: 1, finished: false, complete: false, found: [{ booking: list[0].code }] });
    await runRecordCheck({ now: soon(), budgetMs: 60000 }); // the next day: the other two
    expect(await last()).toMatchObject({ checked: 2, finished: true, complete: true, found: [{ booking: list[0].code, bookingId: list[0]._id, state: 'changed' }] });
    await rawBooking(list[0]._id, { $set: { outcome: 'completed' } }); // the value is right again
    await rawBooking(list[2]._id, { $set: { outcome: 'closed_no_fault' } });
    await runRecordCheck({ now: soon(), budgetMs: 0, page: 1 }); // a new round looked only at the first booking: the older results count for the others
    expect(await last()).toMatchObject({ checked: 1, finished: false, complete: true, found: [] });
    await runRecordCheck({ now: soon(), budgetMs: 60000 });
    expect(await last()).toMatchObject({ complete: true, found: [{ booking: list[2].code }] });
  });
  test('no checkpoint over a log that was rewritten with right hashes, also when the seals were destroyed', async () => {
    const b = await agreed();
    await rawBooking(b._id, { $set: { 'terms.agreed.amount': 1 } });
    ok(await get(app, admin, '/api/admin/records/checkpoint')); // one changed booking is not a problem of the log
    const entries = await WorkRecordEntry.find().sort({ n: 1 }).lean();
    const rewrite = async () => {
      let prevHash = GENESIS_HASH;
      const hashes = new Map();
      for (const l of await AuditLog.find().sort({ seq: 1 }).lean()) {
        const fixed = { ...l, reason: l.seq === 1 ? 'x' : l.reason, prevHash };
        prevHash = computeHash(fixed);
        hashes.set(l.seq, prevHash);
        await AuditLog.collection.updateOne({ _id: l._id }, { $set: { reason: fixed.reason, prevHash: fixed.prevHash, hash: prevHash } });
      }
      return hashes;
    };
    const hashes = await rewrite();
    const garbage = Buffer.alloc(64, 1).toString('base64');
    for (const e of entries) await rawEntry({ _id: e._id }, { $set: { sig: garbage } }); // the registers are the old ones
    expect(code(await get(app, admin, '/api/admin/records/checkpoint'))).toEqual([409, 'RECORD_LOG_CHANGED']);
    for (const e of entries) await rawEntry({ _id: e._id }, { $set: { register: { seq: e.register.seq, hash: hashes.get(e.register.seq) } } }); // and now they fit
    expect(code(await get(app, admin, '/api/admin/records/checkpoint'))).toEqual([409, 'RECORD_LOG_CHANGED']);
  });
  test('the checkpoint: signed, written to the log, compared later; refused over a log with a problem or without a key', async () => {
    const b = await agreed();
    const res = await get(app, admin, '/api/admin/records/checkpoint');
    const file = ok(res);
    expect(file).toEqual({ format: 'dlm-checkpoint-1', seq: expect.any(Number), hash: expect.any(String), entries: 2, at: expect.any(String), keyId: expect.any(String), sig: expect.any(String) });
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="checkpoint-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(await AuditLog.findOne({ action: 'record.checkpoint' }).lean()).toMatchObject({ actorRole: 'admin', details: { seq: file.seq, entries: 2 } });
    const compare = (f) => post(app, admin, '/api/admin/records/checkpoint/check', { file: f });
    ok(await act(app, worker, b._id, 'confirm-done'));
    expect(ok(await compare(file))).toEqual({ result: 'match', seq: file.seq, at: file.at });
    expect(ok(await compare({ ...file, entries: 1 }))).toEqual({ result: 'not_ours' });
    for (const bad of [undefined, 'text', { a: 1 }, { ...file, extra: 'x' }]) expect(code(await compare(bad))).toEqual([400, 'CHECKPOINT_INVALID']);
    // the newest end is cut off, and the attacker leaves a right chain
    await AuditLog.collection.deleteMany({ seq: { $gte: file.seq } });
    await WorkRecordEntry.collection.deleteMany({ n: { $gte: 2 } });
    expect(ok(await compare(file))).toMatchObject({ result: 'problem' });
    await AuditLog.collection.updateOne({ seq: 1 }, { $set: { reason: 'x' } });
    expect(code(await get(app, admin, '/api/admin/records/checkpoint'))).toEqual([409, 'RECORD_LOG_CHANGED']);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    process.env.SEAL_KEY = '';
    expect(code(await get(app, admin, '/api/admin/records/checkpoint'))).toEqual([409, 'SEAL_KEY_MISSING']);
  });
});

test('npm run records:check: the same answers, exit code 1 for a problem, never the key', async () => {
  const run = async (...args) => {
    const env = { ...process.env, MONGO_URI: mongoose.connection.client.s.url.replace(/\/?$/, `/${mongoose.connection.name}`) };
    try { return { code: 0, ...(await promisify(execFile)('node', ['scripts/checkRecords.js', ...args], { env })) }; } catch (err) { return err; }
  };
  const b = await completedBooking(app, customer, worker);
  const file = ok(await get(app, admin, '/api/admin/records/checkpoint'));
  const folder = await mkdtemp(join(tmpdir(), 'dlm-test-'));
  try {
    await writeFile(join(folder, 'c.json'), JSON.stringify(file));
    const [good, compared] = await Promise.all([run(), run('--checkpoint', join(folder, 'c.json'))]);
    expect(good.code).toBe(0);
    expect(good.stdout).toMatch(/1 booking/);
    expect(good.stdout).toMatch(/Public key/);
    expect(compared.stdout).toMatch(/checkpoint.*matches/i);
    await rawBooking(b._id, { $set: { outcome: 'closed_no_fault' } });
    const bad = await run();
    expect(bad.code).toBe(1);
    expect(bad.stdout + bad.stderr).toContain(`${await codeOf(b._id)}: changed`);
    for (const r of [good, compared, bad]) expect(r.stdout + r.stderr).not.toContain(KEY);
  } finally {
    await rm(folder, { recursive: true });
  }
}, 60000);
