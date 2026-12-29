// The database part of the sealed record of the arrivals (Module 10). The pure part is visitCheck.js. The same rules as for the work record:
// only the code that has just made a step may seal it, nothing is ever sealed later, and a problem with the
// record never stops a person's step.
import mongoose from 'mongoose';
import AuditLog from '../../models/AuditLog.js';
import Booking from '../../models/Booking.js';
import JobVisit from '../../models/JobVisit.js';
import SafetyReport from '../../models/SafetyReport.js';
import VisitEntry from '../../models/VisitEntry.js';
import { sealKeys } from '../record/keys.js';
import { ownStep, sealEntry } from '../record/record.js';
import { VISIT_SEALED, checkVisit, visitEvents } from './visitCheck.js';

// The log lines name the BOOKING: a safety report of an old booking has an entry too, and such a booking has no visit.
const VISIT_RECORDS = Object.freeze({ Model: VisitEntry, action: VISIT_SEALED, targetType: 'JobVisit' });

// visit: what the step's own update returned (or reports: [the new report]); now: the time that the step has. true = sealed.
export async function sealVisitStep(b, { visit = null, reports = [] }, key, now) {
  try {
    await sealEntry(VISIT_RECORDS, { _id: b._id, code: b.code, synthetic: b.synthetic }, ownStep(visitEvents(visit, reports), key, now));
    return true;
  } catch (err) { // the booking code and the kind of error only: never a word of a person, a code or a place
    console.error(`arrival record: ${b?.code} ${key} has no complete seal (${err?.name ?? 'Error'})`);
    return false;
  }
}

// A step is written in the order visit, entry, log, and read the other way round (as in services/record/record.js).
export async function checkVisitOf(bookingId, { now = new Date() } = {}) {
  const b = await Booking.findById(bookingId).select('code').lean();
  if (!b) return null;
  const named = await AuditLog.find({ targetType: 'JobVisit', targetId: String(b._id), action: VISIT_SEALED }).sort({ seq: 1 }).lean();
  const entries = await VisitEntry.find({ booking: b.code }).sort({ n: 1 }).lean();
  const [visit, reports] = await Promise.all([JobVisit.findOne({ booking: b._id }).lean(), SafetyReport.find({ booking: b._id }).sort({ at: 1, _id: 1 }).lean()]);
  const have = new Set(named.map((l) => l.seq));
  const wanted = entries.map((e) => e.register?.seq).filter((seq) => Number.isInteger(seq) && !have.has(seq));
  const others = wanted.length ? await AuditLog.find({ seq: mongoose.trusted({ $in: wanted }) }).lean() : [];
  return { visit, reports, result: checkVisit({ code: b.code, visit, reports, entries, log: [...named, ...others], keys: sealKeys().ring, now }) };
}
