// The recordings of a case (Module 9): a person's own voice, up to 60 seconds, for the admin. The website does not turn a recording
// into text and does not understand it. Only the speaker and, while the case is open, an admin can hear it. The bytes are in the evidence
// storage (use: 'case_recording'); when they are deleted, by the person or by time, the facts stay (date, length, SHA-256).
import mongoose from 'mongoose';
import { fileTypeFromBuffer } from 'file-type';
import DisputeCase from '../../models/DisputeCase.js';
import EvidenceFile from '../../models/EvidenceFile.js';
import { DISPUTES } from '../../config/disputes.js';
import { httpError } from '../../utils/httpError.js';
import { writeAudit } from '../audit.js';
import { sha256 } from '../evidence/image.js';
import * as storage from '../evidence/storage.js';
import { recordingsOf } from './caseCheck.js';
import { sealCaseStep } from './caseRecord.js';
import { ACTION_CODES, canRecordFor } from './caseRules.js';

const trusted = (value) => mongoose.trusted(value);
const USE = 'case_recording';
const HOUR = 60 * 60 * 1000;

// The real type from the bytes. A webm or mp4 file that holds only sound is often called a video: accepted here, and stored as sound.
const TYPES = { 'audio/webm': 'audio/webm', 'video/webm': 'audio/webm', 'audio/ogg': 'audio/ogg', 'audio/x-m4a': 'audio/mp4', 'audio/mp4': 'audio/mp4', 'video/mp4': 'audio/mp4' };
export async function recordingType(buffer) {
  const mime = (await fileTypeFromBuffer(buffer))?.mime ?? '';
  const type = TYPES[mime.split(';')[0].trim()];
  if (!type) throw httpError(400, 'CASE_RECORDING_TYPE');
  return type;
}

export async function recordingSpace() {
  const [sum] = await EvidenceFile.aggregate([{ $match: { use: USE } }, { $group: { _id: null, bytes: { $sum: '$size' }, count: { $sum: 1 } } }]);
  return { bytes: sum?.bytes ?? 0, count: sum?.count ?? 0, limit: DISPUTES.RECORDING_SPACE_MB * 1024 * 1024 };
}
const mustFit = async (more) => { const { bytes, limit } = await recordingSpace(); if (bytes + more > limit) throw httpError(409, 'CASE_RECORDING_SPACE_FULL'); };

// Where a recording is stored in the case: the path of the statement, the answer or the reply.
function pathOf(c, target, role) {
  if (target === 'statement') return role === c.openedBy ? 'statement' : 'answer';
  return `questions.${c.questions.findIndex((q) => String(q._id) === target)}.reply`;
}
const must = (result) => { if (!result.ok) throw httpError(ACTION_CODES[result.code] ?? 400, result.code); };
const log = (c, action, actor, role, details = {}) => writeAudit({ actor, actorRole: role, action, targetType: 'DisputeCase', targetId: c._id, details: { code: c.code, booking: c.bookingCode, kind: c.kind, ...details } });

export async function addRecording({ c, target, role, actor, buffer, seconds }) {
  must(canRecordFor(c, target, role, new Date()));
  const type = await recordingType(buffer);
  await mustFit(buffer.length);
  const fileId = await storage.save(buffer, { contentType: type, use: USE });
  let saved = null;
  let recording;
  try {
    await mustFit(0); // another recording may have taken the last space in the same moment
    for (let attempt = 0; attempt < 5 && !saved; attempt += 1) {
      const now = new Date();
      const current = await DisputeCase.findById(c._id).lean();
      must(canRecordFor(current, target, role, now));
      recording = { _id: new mongoose.Types.ObjectId(), at: now, type, sha256: sha256(buffer), size: buffer.length, seconds, status: 'kept', fileId, removedAt: null, removedBy: null };
      saved = await DisputeCase.findOneAndUpdate({ _id: c._id, status: 'open', version: current.version }, { $set: { [`${pathOf(current, target, role)}.recording`]: recording }, $inc: { version: 1 } }, { returnDocument: 'after', runValidators: true }).lean();
    }
    if (!saved) throw httpError(409, 'CASE_CHANGED');
  } catch (err) {
    await storage.remove(fileId); // no bytes without facts
    throw err;
  }
  await sealCaseStep(saved, `recording:${recording._id}`, recording.at);
  try {
    await log(saved, 'case.recording_added', actor, role, { recording: String(recording._id), size: recording.size });
  } catch (err) {
    console.error(`case ${saved.code}: the log entry failed (${err?.name ?? 'Error'})`);
  }
  return saved;
}

export const findRecording = (c, rid) => recordingsOf(c).find((x) => String(x.recording._id) === String(rid)) ?? null;

// The bytes for the speaker, or for an admin while the case is open (every listening of an admin is written to the log). null = not for you.
export async function readRecording({ c, rid, viewer, actor }) {
  const found = findRecording(c, rid);
  if (!found || found.recording.status !== 'kept') return null;
  if (viewer === 'admin' ? c.status !== 'open' : found.by !== viewer) return null;
  const file = await storage.read(found.recording.fileId);
  if (file && viewer === 'admin') await log(c, 'case.recording_heard', actor, 'admin', { recording: String(rid), by: found.by });
  return file;
}

// Marks a recording as deleted, then removes the bytes. The place in the case is found again by its id, so a new question does not matter.
async function forget(c, rid, by, now) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const current = await DisputeCase.findById(c._id).lean();
    const found = findRecording(current, rid);
    if (!found || found.recording.status !== 'kept' || (by !== 'system' && current.status !== 'open')) return null;
    const path = `${pathOf(current, found.target, found.by)}.recording`;
    const saved = await DisputeCase.findOneAndUpdate(
      { _id: c._id, version: current.version }, { $set: { [`${path}.status`]: 'deleted', [`${path}.removedAt`]: now, [`${path}.removedBy`]: by, [`${path}.fileId`]: null }, $inc: { version: 1 } }, { returnDocument: 'after' },
    ).lean();
    if (!saved) continue;
    await removeBytes(found.recording.fileId);
    return saved;
  }
  throw httpError(409, 'CASE_CHANGED');
}
async function removeBytes(fileId) {
  try {
    await storage.remove(fileId);
  } catch (err) {
    console.error(`a case recording could not be deleted now (${err?.name ?? 'Error'}); the daily job tries again`);
  }
}

export async function deleteRecording({ c, rid, role, actor, now }) {
  const found = findRecording(c, rid);
  if (!found || found.by !== role) throw httpError(404, 'CASE_RECORDING_NOT_FOUND');
  if (c.status !== 'open') throw httpError(409, 'CASE_CLOSED');
  const saved = await forget(c, rid, role, now);
  if (!saved) throw httpError(409, 'CASE_RECORDING_GONE');
  await log(saved, 'case.recording_deleted', actor, role, { recording: String(rid) });
  return saved;
}

// ---- the daily job: recordings whose time is over, and bytes that no case names (a crash in the middle) ----
export async function cleanUpRecordings({ now = new Date() } = {}) {
  const before = new Date(now.getTime() - DISPUTES.RECORDING_KEEP_DAYS * 24 * HOUR);
  const kept = { $or: ['statement.recording.status', 'answer.recording.status', 'questions.reply.recording.status'].map((path) => ({ [path]: 'kept' })) };
  let expired = 0;
  for (const c of await DisputeCase.find({ ...kept, closedAt: trusted({ $ne: null, $lte: before }) }).limit(DISPUTES.RECORDINGS_PER_DAY).lean()) {
    for (const { recording } of recordingsOf(c)) if (recording.status === 'kept' && await forget(c, recording._id, 'system', now)) expired += 1;
  }
  // one hour old at least, so an upload that runs now is safe
  const old = await EvidenceFile.find({ use: USE, createdAt: trusted({ $lt: new Date(now.getTime() - HOUR) }) }).select('_id').lean();
  const named = new Set((await DisputeCase.find(kept).select('openedBy statement.recording answer.recording questions').lean()).flatMap(recordingsOf).map(({ recording }) => String(recording.fileId)));
  let cleaned = 0;
  for (const f of old.filter((x) => !named.has(String(x._id))).slice(0, DISPUTES.RECORDINGS_PER_DAY)) {
    await removeBytes(f._id);
    cleaned += 1;
  }
  return { expired, cleaned };
}
