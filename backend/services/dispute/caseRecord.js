// The database part of the sealed record of a case (Module 9). The pure part is caseCheck.js. The same rules as for the work record:
// only the code that has just made a step may seal it, nothing is ever sealed later, and a problem with the
// record never stops a person's step.
import mongoose from 'mongoose';
import AuditLog from '../../models/AuditLog.js';
import Booking from '../../models/Booking.js';
import CaseEntry from '../../models/CaseEntry.js';
import DisputeCase from '../../models/DisputeCase.js';
import { sha256 } from '../evidence/image.js';
import * as storage from '../evidence/storage.js';
import { sealKeys } from '../record/keys.js';
import { ownStep, sealEntry } from '../record/record.js';
import { caseEvents, checkCase, recordingsOf } from './caseCheck.js';

const CASE_RECORDS = Object.freeze({ Model: CaseEntry, action: 'case.sealed', targetType: 'DisputeCase' });

// c: the case that the step's own update returned; now: the time that the step has in the case. true = sealed.
export async function sealCaseStep(c, key, now) {
  try {
    await sealEntry(CASE_RECORDS, c, ownStep(caseEvents(c), key, now));
    return true;
  } catch (err) { // the case code and the kind of error only: never a word of a person
    console.error(`case record: ${c?.code} ${key} has no complete seal (${err?.name ?? 'Error'})`);
    return false;
  }
}

// A step is written in the order case, entry, log, and read the other way round (as in services/record/record.js). -> { c, booking, result }
export async function checkCaseById(id, { now = new Date() } = {}) {
  const named = await AuditLog.find({ targetType: 'DisputeCase', targetId: String(id), action: 'case.sealed' }).sort({ seq: 1 }).lean();
  const code = (await DisputeCase.findById(id).select('code').lean())?.code;
  const entries = code ? await CaseEntry.find({ booking: code }).sort({ n: 1 }).lean() : [];
  const c = await DisputeCase.findById(id).lean();
  if (!c) return null;
  const have = new Set(named.map((l) => l.seq));
  const wanted = entries.map((e) => e.register?.seq).filter((seq) => Number.isInteger(seq) && !have.has(seq));
  const others = wanted.length ? await AuditLog.find({ seq: mongoose.trusted({ $in: wanted }) }).lean() : [];
  const booking = await Booking.findById(c.booking).lean();
  const files = {};
  for (const { recording: r } of recordingsOf(c)) if (r.status === 'kept') {
    const file = await storage.read(r.fileId);
    if (file) files[String(r._id)] = sha256(file.data);
  }
  return { c, booking, result: checkCase({ c, entries, log: [...named, ...others], booking, files, keys: sealKeys().ring, now }) };
}
