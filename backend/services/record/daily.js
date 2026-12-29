// The daily job of the work records (Module 8), called by controllers/cronController.js. It never makes or signs an entry for a step
// that somebody else did. Deleting a photo whose time is over IS a step of the server itself, so that one is sealed (photos.js).
import RecordCheck from '../../models/RecordCheck.js';
import { WORK_RECORD } from '../../config/workRecord.js';
import { checkLog, checkMany } from './record.js';

export { cleanUpPhotos } from './photos.js';

// The daily check goes through the bookings in the order of their codes and may need several days for one round. checks: the kept
// results, newest first. found: every problem that no newer check has looked at again, so it never disappears from the admin's page only
// because the check went on with other bookings. complete: together these checks have reached every booking.
export function dailyFindings(checks) {
  const covers = (c, code) => (c.after === null || code > c.after) && (c.next === null || code <= c.next);
  const found = checks.flatMap((c, i) => c.found.filter((f) => !checks.slice(0, i).some((newer) => covers(newer, f.booking))));
  let upTo = '';
  let complete = false;
  for (let step = 0; step < checks.length && !complete; step += 1) {
    const going = checks.filter((c) => (c.after ?? '') <= upTo && (c.next === null || c.next > upTo));
    if (!going.length) break;
    complete = going.some((c) => c.next === null);
    upTo = going.reduce((max, c) => (c.next > max ? c.next : max), upTo);
  }
  return { found: found.sort((a, b) => (a.booking < b.booking ? -1 : 1)), complete };
}

// Checks the log and as many bookings as the time allows, and goes on the next day where it stopped.
export async function runRecordCheck({ now = new Date(), budgetMs = WORK_RECORD.CHECK_BUDGET_MS, page = WORK_RECORD.CHECK_PAGE } = {}) {
  const started = Date.now();
  const until = started + budgetMs;
  const last = await RecordCheck.findOne().sort({ at: -1, _id: -1 }).select('next').lean();
  const { ok, count, badSeq = null, problemCode = null } = await checkLog();
  const total = { checked: 0, states: {}, found: [] };
  const after = last?.next ?? null;
  let next = after;
  do {
    const part = await checkMany({ after: next, limit: page, now, until });
    total.checked += part.checked;
    for (const [state, n] of Object.entries(part.states)) total.states[state] = (total.states[state] ?? 0) + n;
    total.found.push(...part.found);
    next = part.next;
  } while (next !== null && Date.now() < until);
  const saved = await RecordCheck.create({ at: now, ms: Date.now() - started, after, next, checked: total.checked, states: total.states, log: { ok, count, badSeq, problemCode }, found: total.found.slice(0, WORK_RECORD.PROBLEMS_KEPT) });
  const old = await RecordCheck.find().sort({ at: -1, _id: -1 }).skip(WORK_RECORD.CHECKS_KEPT).select('_id').lean();
  if (old.length) await RecordCheck.collection.deleteMany({ _id: { $in: old.map((o) => o._id) } });
  return { checked: saved.checked, changed: total.states.changed ?? 0, incomplete: total.states.incomplete ?? 0, logOk: ok, finished: next === null };
}
