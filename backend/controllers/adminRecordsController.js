// Module 8, admin side: the state of the seals, the check of all records, and the checkpoint file that the team keeps outside the
// database. Nothing here changes, repairs or signs a record.
import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import RecordCheck from '../models/RecordCheck.js';
import WorkPhoto from '../models/WorkPhoto.js';
import WorkRecordEntry from '../models/WorkRecordEntry.js';
import { WORK_RECORD } from '../config/workRecord.js';
import { httpError } from '../utils/httpError.js';
import { writeAudit } from '../services/audit.js';
import { pktDate } from '../services/booking/schedule.js';
import { checkCheckpoint } from '../services/record/check.js';
import { dailyFindings } from '../services/record/daily.js';
import { sealKeys } from '../services/record/keys.js';
import { photoSpace } from '../services/record/photos.js';
import { checkLog, checkMany, recordStart } from '../services/record/record.js';
import { makeCheckpoint } from '../services/record/seal.js';

const logView = ({ ok, count, badSeq = null, problemCode = null }) => ({ ok, count, badSeq, problemCode });

// the page links to the booking: its id for every code (null when the booking is gone)
async function withIds(found) {
  const ids = new Map((await Booking.find({ code: mongoose.trusted({ $in: found.map((f) => f.booking) }) }).select('code').lean()).map((b) => [b.code, b._id]));
  return found.map((f) => ({ booking: f.booking, bookingId: ids.get(f.booking) ?? null, state: f.state, problems: f.problems }));
}

// GET /api/admin/records
export const getRecordsOverview = async (req, res) => {
  const { state, key } = sealKeys();
  const [start, checks, entries, unsigned, space, reportsWaiting] = await Promise.all([
    recordStart(),
    RecordCheck.find().sort({ at: -1, _id: -1 }).limit(WORK_RECORD.CHECKS_KEPT).lean(),
    WorkRecordEntry.countDocuments(),
    WorkRecordEntry.countDocuments({ sig: null }),
    photoSpace(),
    WorkPhoto.countDocuments({ status: 'kept', 'report.status': 'waiting' }),
  ]);
  const [last] = checks;
  const { found, complete } = dailyFindings(checks);
  res.set('Cache-Control', 'no-store');
  res.json({
    key: { state, keyId: key?.keyId ?? null },
    startedAt: start?.from ?? null,
    lastCheck: last ? { at: last.at, checked: last.checked, finished: last.next === null, complete, states: last.states, log: last.log, found: await withIds(found.slice(0, WORK_RECORD.PROBLEMS_KEPT)) } : null,
    entries, unsigned, space, reportsWaiting,
  });
};

// GET /api/admin/records/check?after=  — 50 bookings at a time; the whole log with the first page
export const checkRecords = async (req, res) => {
  const { after = null } = req.validated.query;
  const [log, page] = await Promise.all([after === null ? checkLog() : null, checkMany({ after })]);
  res.set('Cache-Control', 'no-store');
  res.json({ checked: page.checked, states: page.states, found: await withIds(page.found), next: page.next, log: log ? logView(log) : null });
};

// GET /api/admin/records/checkpoint  — signed for the newest log entry; never over a log that has a problem
export const getCheckpoint = async (req, res) => {
  const now = new Date();
  const { key } = sealKeys();
  if (!key) throw httpError(409, 'SEAL_KEY_MISSING');
  const log = await checkLog();
  if (!log.ok || log.badSeals) throw httpError(409, 'RECORD_LOG_CHANGED');
  const file = makeCheckpoint(key, { seq: log.seq, hash: log.hash, entries: log.entries, at: now });
  await writeAudit({ actor: req.user._id, actorRole: 'admin', action: 'record.checkpoint', targetType: 'AuditLog', details: { seq: file.seq, entries: file.entries } });
  res.set({ 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="checkpoint-${pktDate(now)}.json"` });
  res.json(file);
};

// POST /api/admin/records/checkpoint/check { file }
export const compareCheckpoint = async (req, res) => {
  const log = await checkLog();
  res.set('Cache-Control', 'no-store');
  res.json(checkCheckpoint(req.validated.body.file, { keys: sealKeys().ring, log, hashAt: log.hashAt, entries: log.entries }));
};
