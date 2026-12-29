// The database part of the work record (Module 8).
//   sealStep       makes and signs the entries of a step that THIS server has just done
//   loadRecord     the entries, photos and log entries of some bookings; checkBooking, checkMany: the check (check.js)
//
// sealStep is called only by the code that has just made a successful conditional update, with the booking that this update returned
// (never read again) and with the exact keys of the step. NOTHING ELSE makes or signs an entry: no cron, no page, no script. A
// function that seals "whatever is missing" would also seal what somebody wrote into the database by hand.
// A crash in the middle therefore leaves a step without a seal; the check calls it "incomplete" and it stays so.
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import AuditLog from '../../models/AuditLog.js';
import Booking from '../../models/Booking.js';
import User from '../../models/User.js';
import WorkerProfile from '../../models/WorkerProfile.js';
import WorkPhoto from '../../models/WorkPhoto.js';
import WorkRecordEntry from '../../models/WorkRecordEntry.js';
import { WORK_RECORD } from '../../config/workRecord.js';
import { writeAudit } from '../audit.js';
import { GENESIS_HASH } from '../auditChain.js';
import { shortName } from '../booking/views.js';
import { sha256 } from '../evidence/image.js';
import * as storage from '../evidence/storage.js';
import { checkRecord, createLogCheck, indexLog, withoutLogProblem } from './check.js';
import { buildEntry } from './entry.js';
import { recordEvents } from './events.js';
import { sealKeys } from './keys.js';
import { sealState, signSeal } from './seal.js';

const trusted = (value) => mongoose.trusted(value);
const isDuplicate = (err) => err?.code === 11000;
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// A short database error is tried again at most twice. A duplicate or an invalid document is not a short error.
async function retry(run) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await run();
    } catch (err) {
      if (attempt >= 2 || isDuplicate(err) || err?.name === 'ValidationError') throw err;
      await pause(40 * (attempt + 1));
    }
  }
}

// The names for the entries: the worker's public name and worker ID, the customer's short name. Never a phone number.
export async function recordPeople(bookings) {
  const [users, profiles] = await Promise.all([
    User.find({ _id: trusted({ $in: bookings.flatMap((b) => [b.customer, b.workerUser]) }) }).select('name').lean(),
    WorkerProfile.find({ _id: trusted({ $in: bookings.map((b) => b.worker) }) }).select('workerIdCode').lean(),
  ]);
  const name = new Map(users.map((u) => [String(u._id), u.name]));
  const code = new Map(profiles.map((p) => [String(p._id), p.workerIdCode]));
  return (b) => ({ customerName: shortName(name.get(String(b.customer))), workerName: name.get(String(b.workerUser)) ?? '', workerIdCode: code.get(String(b.worker)) ?? null });
}

// ---- the start of the records: one log entry, written by the first step ever ----
export async function recordStart() {
  const first = await AuditLog.findOne({ action: 'record.started' }).sort({ seq: 1 }).select('seq details').lean();
  return first ? { from: new Date(first.details?.from ?? NaN), seq: first.seq } : null;
}
async function ensureStarted(now) {
  if (!(await AuditLog.exists({ action: 'record.started' }))) await writeAudit({ action: 'record.started', details: { from: now.toISOString() } });
}

// ---- making a seal ----
// Where the entries are kept, and the name of their lines in the audit log. The cases of Module 9 use the same code with a store of their own.
const WORK_RECORDS = Object.freeze({ Model: WorkRecordEntry, action: 'record.sealed', targetType: 'Booking' });

// Stores the entry as the next one of the booking. null = this step already has an entry.
async function storeEntry(Model, booking, event) {
  const sealedAt = new Date(); // when the entry is made; the time of the step is event.eventAt
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const last = await retry(() => Model.findOne({ booking: booking.code }).sort({ n: -1 }).select('n entryHash').lean());
    const entry = {
      ...buildEntry({
        booking: booking.code, n: (last?.n ?? 0) + 1, key: event.key, kind: event.kind, eventAt: event.eventAt, sealedAt, prev: last?.entryHash ?? GENESIS_HASH,
        salt: randomBytes(16).toString('hex'), content: event.content,
      }),
      ...(booking.synthetic ? { synthetic: true } : {}),
    };
    try {
      return (await retry(() => Model.create(entry))).toObject();
    } catch (err) {
      if (!isDuplicate(err)) throw err;
      const same = await Model.findOne({ booking: booking.code, key: event.key }).lean();
      if (same) return same.entryHash === entry.entryHash ? same : null; // our own entry after a short error, or another request was first
      // another step of this booking took the number: read the newest entry again
    }
  }
  throw new Error('no free number for the entry');
}

// booking: { _id, code, synthetic } of a booking, or of a case
export async function sealEntry({ Model, action, targetType }, booking, event) {
  const entry = await storeEntry(Model, booking, event);
  if (!entry) return;
  const logged = await retry(() => writeAudit({
    action, targetType, targetId: booking._id, details: { code: booking.code, n: entry.n, key: entry.key, entry: entry.entryHash },
  }));
  const register = { seq: logged.seq, hash: logged.hash };
  const { key } = sealKeys();
  await retry(() => Model.setSeal(entry._id, { register, keyId: key?.keyId ?? null, sig: key ? signSeal(key, entry.entryHash, register) : null }));
}

// The step that was made just now: exactly one step with this key, at exactly this time. A second line with the same key can only have
// been written into the database by hand before the real step; then nothing is signed, and the check says "incomplete".
export function ownStep(events, key, now) {
  const found = events.filter((e) => e.key === key);
  if (found.length !== 1 || new Date(found[0].eventAt ?? NaN).getTime() !== now.getTime()) throw new Error('the booking does not show exactly this step');
  return found[0];
}

// keys: for example ['agreement:2']; now: the time that the step has in the booking; photo: the photo document for a photo step. Never throws: a problem with the record must never
// stop a person's step (hard rule 8). true = every key has its entry, its log entry and (with a key) its signature.
export async function sealStep(booking, keys, now, { photo = null } = {}) {
  let done = true;
  let events = [];
  try {
    await retry(() => ensureStarted(now));
    const people = keys.some((k) => k.startsWith('agreement:')) ? (await retry(() => recordPeople([booking])))(booking) : {};
    events = recordEvents(booking, photo ? [photo] : [], people);
  } catch (err) {
    reportFailure(booking, keys, err);
    return false;
  }
  for (const key of keys) {
    try {
      await sealEntry(WORK_RECORDS, booking, ownStep(events, key, now));
    } catch (err) {
      done = false;
      reportFailure(booking, [key], err);
    }
  }
  return done;
}
// The booking code and the kind of error only: no name, no text of a person, no key.
const reportFailure = (booking, keys, err) => console.error(`work record: ${booking?.code} ${keys.join(', ')} has no complete seal (${err?.name ?? 'Error'}: ${String(err?.message ?? '').slice(0, 120)})`);

// ---- loading and checking ----
async function storedHash(photo) {
  if (photo.status !== 'kept') return null;
  const file = await storage.read(photo.fileId);
  return file ? sha256(file.data) : null;
}
const photoIdOf = (key) => /^photo_added:([0-9a-f]{24})$/.exec(key)?.[1];

// Everything the check needs for these booking codes: Map code -> { booking, people, entries, photos } and the log entries.
// A step is written in the order booking (or photo), entry, log. It is read the other way round, one after the other: then a step that
// somebody makes in this moment can only look like "not sealed yet" (waiting), never like a change.
export async function loadRecords(codes) {
  const named = await AuditLog.find({ action: 'record.sealed', 'details.code': trusted({ $in: codes }) }).sort({ seq: 1 }).lean();
  const entries = await WorkRecordEntry.find({ booking: trusted({ $in: codes }) }).sort({ booking: 1, n: 1 }).lean();
  const bookings = await Booking.find({ code: trusted({ $in: codes }) }).select('-statusHistory -match').lean();
  const have = new Set(named.map((l) => l.seq));
  const wanted = entries.map((e) => e.register?.seq).filter((seq) => Number.isInteger(seq) && !have.has(seq));
  const [others, photos, people] = await Promise.all([
    wanted.length ? AuditLog.find({ seq: trusted({ $in: wanted }) }).lean() : [],
    // the photos of these bookings, and photos named in an entry that somebody moved to another booking
    WorkPhoto.find({ $or: [{ booking: trusted({ $in: bookings.map((b) => b._id) }) }, { _id: trusted({ $in: entries.map((e) => photoIdOf(e.key)).filter(Boolean) }) }] }).sort({ at: 1, _id: 1 }).lean(),
    recordPeople(bookings),
  ]);
  const byCode = (list, key) => Map.groupBy(list, key);
  const entriesOf = byCode(entries, (e) => e.booking);
  const booking = new Map(bookings.map((b) => [b.code, b]));
  const log = indexLog([...named, ...others]);
  const records = new Map(codes.map((code) => {
    const b = booking.get(code) ?? null;
    const own = entriesOf.get(code) ?? [];
    const ids = new Set(own.map((e) => photoIdOf(e.key)));
    return [code, { booking: b, people: b ? people(b) : undefined, entries: own, photos: photos.filter((p) => (b && String(p.booking) === String(b._id)) || ids.has(String(p._id))) }];
  }));
  return { records, log };
}

async function withHash(photo) {
  const fileHash = await storedHash(photo);
  if (photo.status !== 'kept' || fileHash) return { ...photo, fileHash };
  const again = await WorkPhoto.findById(photo._id).lean(); // no picture: was it deleted in this moment?
  return { ...(again ?? photo), fileHash: null };
}

async function check(code, record, { log, start, now }) {
  const photos = [];
  for (const p of record.photos) photos.push(await withHash(p)); // one after the other: pictures are big
  try {
    return checkRecord({ code, ...record, photos, log, start, keys: sealKeys().ring, now });
  } catch (err) {
    // the website never writes data that the check cannot read; one such booking must not stop the check of all others
    console.error(`work record: ${code} holds damaged data (${err?.name ?? 'Error'})`);
    return { state: 'changed', problems: [{ code: 'booking_differs' }], waiting: [], before: [], sealed: [], count: record.entries.length };
  }
}

// One booking: { entries, photos, log, result }. The booking is read again here, together with its entries.
export async function checkBooking(code, { now = new Date() } = {}) {
  const [{ records, log }, start] = await Promise.all([loadRecords([code]), recordStart()]);
  const record = records.get(code);
  return { ...record, log, start, result: await check(code, record, { log, start, now }) };
}

// ---- the check of many bookings: every code that the log, the entries or the bookings know, 50 at a time ----
async function nextCodes(after, limit) {
  const later = trusted({ $gt: after ?? '' });
  const distinct = async (Model, match, field) => (await Model.aggregate([{ $match: match }, { $group: { _id: `$${field}` } }, { $sort: { _id: 1 } }, { $limit: limit }])).map((x) => x._id);
  const lists = await Promise.all([
    distinct(AuditLog, { action: 'record.sealed', 'details.code': { $gt: after ?? '' } }, 'details.code'),
    distinct(WorkRecordEntry, { booking: { $gt: after ?? '' } }, 'booking'),
    Booking.find({ code: later, $or: [{ acceptedAt: trusted({ $ne: null }) }, { 'terms.version': trusted({ $gt: 0 }) }] }).sort({ code: 1 }).limit(limit).select('code').lean().then((l) => l.map((b) => b.code)),
  ]);
  return [...new Set(lists.flat())].sort().slice(0, limit);
}

// The whole audit log in order, and every seal against it: { ok, count, seq, hash, badSeq?, problemCode? }, hashAt(seq), entries, unsigned.
// badSeals: entries with a signature that is not right, or with a place in the log that says something else. A crash never leaves these,
// so somebody changed the entries or the log, and no checkpoint is signed (a signature that was only taken out looks like a crash).
// The entries are read first: a step that is sealed in this moment is then in the log that is read after them.
export async function checkLog() {
  const { ring } = sealKeys();
  const seals = [];
  let unsigned = 0;
  for await (const e of WorkRecordEntry.find().select('entryHash register keyId sig').lean().cursor()) {
    if (!e.sig) unsigned += 1;
    seals.push({ register: e.register, signed: Boolean(e.sig), sealOk: Boolean(e.sig) && sealState(ring, e) === 'valid' });
  }
  const chain = createLogCheck();
  for await (const entry of AuditLog.find().sort({ seq: 1 }).lean().cursor()) chain.next(entry);
  const badSeals = seals.filter((s) => (s.signed && !s.sealOk) || (s.register && chain.hashAt(s.register.seq) !== s.register.hash)).length;
  return { ...chain.result(seals), hashAt: chain.hashAt, entries: seals.length, unsigned, badSeals };
}

// A seal that is right but does not fit the log says something about the log, and checkLog reports that once, with the first wrong
// place. Only this is taken out here; a log entry that names another entry stays a problem of the booking.
function withoutLogProblems(record, log, result) {
  const entry = new Map(record.entries.map((e) => [e.n, e]));
  const problems = result.problems.map((p) => (p.code === 'register_differs' && p.sealOk ? { ...p, sealOk: log.at(p.seq)?.hash !== entry.get(p.n)?.register?.hash } : p));
  return withoutLogProblem({ ...result, problems });
}

// -> { checked, states, found: [{ booking, state, problems }], next }. until: stop after this moment (the daily job).
export async function checkMany({ after = null, limit = WORK_RECORD.CHECK_PAGE, now = new Date(), until = null } = {}) {
  const [codes, start] = await Promise.all([nextCodes(after, limit), recordStart()]);
  const { records, log } = await loadRecords(codes);
  const answer = { checked: 0, states: {}, found: [], next: codes.length === limit ? codes.at(-1) : null };
  for (const code of codes) {
    const record = records.get(code);
    const result = withoutLogProblems(record, log, await check(code, record, { log, start, now }));
    answer.checked += 1;
    answer.states[result.state] = (answer.states[result.state] ?? 0) + 1;
    if (['changed', 'incomplete'].includes(result.state)) answer.found.push({ booking: code, state: result.state, problems: result.problems.map(({ code: c, n, key, part }) => ({ code: c, ...(n === undefined ? {} : { n }), ...(key ? { key } : {}), ...(part ? { part } : {}) })) }); // the same fields as problemView (views.js)
    if (until !== null && Date.now() >= until) { answer.next = code; break; }
  }
  if (answer.next !== null && answer.next === codes.at(-1) && codes.length < limit) answer.next = null; // the time was over exactly at the end
  return answer;
}
