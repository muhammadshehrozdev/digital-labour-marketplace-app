// What each person may see of a work record (Module 8). Explicit field lists only: no account ids, no file ids, no hashes of photos,
// no phone number, email, CNIC or payment note (none of them is in an entry either).
import { WORK_RECORD } from '../../config/workRecord.js';
import WorkRecordEntry from '../../models/WorkRecordEntry.js';
import { shortName } from '../booking/views.js';
import { isoTime, shortCode, showCode } from './entry.js';
import { recordEvents } from './events.js';
import { canDeletePhoto, canReportPhoto, canSeePhoto, photoActions } from './photoRules.js';
import { photosOf } from './photos.js';

// Only plain values: an entry that somebody damaged in the database must never break a page.
const value = (v) => (['string', 'number', 'boolean'].includes(typeof v) ? v : null);
const pick = (from, fields) => Object.fromEntries(fields.map((k) => [k, value(from?.[k])]));
const FIELDS = {
  work: ['skillId', 'skillName', 'category', 'taskType', 'jobCode', 'description'],
  when: ['day', 'slot', 'duration'],
  place: ['city', 'area'],
  price: ['amount', 'unit', 'quantity', 'total', 'advance'],
  conditions: ['materials', 'paymentTiming', 'paymentMethod', 'visitCharge', 'extraWork', 'note'],
  consent: ['version', 'offeredBy', 'offeredAt', 'agreedBy', 'agreedAt'],
  step: ['by', 'at'],
  photo: ['stage', 'by', 'at', 'reason'],
  payment: ['kind', 'amount', 'method', 'paidOn', 'recordedBy', 'answer', 'answeredAt', 'reason'],
  result: ['type', 'decision', 'status', 'outcome', 'completionMethod', 'at'],
};
function contentView(content) {
  const view = {};
  if (content?.people) view.people = { customer: pick(content.people.customer, ['name']), worker: pick(content.people.worker, ['name', 'workerId']) };
  for (const [part, fields] of Object.entries(FIELDS)) if (content?.[part] && typeof content[part] === 'object') view[part] = pick(content[part], fields);
  return view;
}
const codeOf = (hash) => (/^[0-9a-f]{64}$/.test(String(hash)) ? showCode(shortCode(hash)) : null);

export const entryView = (e, sealed) => ({
  n: value(e.n), key: value(e.key), kind: value(e.kind), eventAt: isoTime(e.eventAt), sealedAt: isoTime(e.sealedAt), sealed: sealed.includes(e.n), code: codeOf(e.entryHash), content: contentView(e.content),
});

// viewer: 'customer' | 'worker' | 'admin'
export function photoView(b, p, viewer, now) {
  return {
    _id: p._id,
    by: p.by,
    stage: p.stage,
    status: p.status,
    at: p.at,
    width: p.width,
    height: p.height,
    removedAt: p.removedAt ?? null,
    removedBy: p.removedBy ?? null,
    removeReason: p.removeReason ?? null,
    report: p.report ? { status: p.report.status, mine: p.report.by === viewer, ...(viewer === 'admin' ? { by: p.report.by, reason: p.report.reason, at: p.report.at } : {}) } : null,
    canSee: canSeePhoto(b, p, viewer),
    canDelete: canDeletePhoto(b, p, viewer, now).ok,
    canReport: canReportPhoto(p, viewer).ok,
  };
}

// The newest version that both people agreed, as the booking says it now, with the time of its seal (null = no seal).
function agreementView(b, people, entries) {
  const version = b.terms?.agreed?.version;
  const event = version ? recordEvents(b, [], { ...people, customerName: shortName(people.customerName) }).findLast((e) => e.key === `agreement:${version}`) : null;
  if (!event) return null;
  const { consent, ...parts } = contentView(event.content);
  const entry = entries.find((e) => e.key === event.key);
  return { version, agreedAt: consent.agreedAt, offeredBy: consent.offeredBy, agreedBy: consent.agreedBy, sealedAt: entry?.sig ? isoTime(entry.sealedAt) : null, ...parts };
}

// What the booking page needs of the record: loaded by the caller together with the other parts of the page.
export async function recordFacts(b) {
  const [photos, entries] = await Promise.all([photosOf(b), WorkRecordEntry.find({ booking: b.code }).select('n key sealedAt sig').lean()]);
  return { photos, entries };
}
// The Module 8 fields of GET /api/bookings/:id and of the admin's booking page. No check here, so nothing here says "nothing was changed".
export const recordFields = (b, { photos, entries, people, viewer, now }) => ({
  agreement: agreementView(b, people, entries),
  workPhotos: photos.map((p) => photoView(b, p, viewer, now)),
  photoActions: photoActions(b, photos, viewer, now),
  record: { entries: entries.length, photoKeepDays: WORK_RECORD.KEEP_DAYS },
});

const paymentView = (p) => ({ _id: p._id, ...pick(p, ['kind', 'amount', 'method', 'paidOn', 'recordedBy', 'status']), respondedAt: isoTime(p.respondedAt), disputeReason: value(p.disputeReason), ...(p.decision ? { decision: pick(p.decision, ['result', 'amount']) } : {}) });

// GET /api/bookings/:id/record. record: the answer of checkBooking (record.js); receipt: text or null.
export function recordView({ booking: b, entries, photos, result, start }, { viewer, now, receipt }) {
  const n = receipt ? Number(receipt.split('.')[1]) : null;
  return {
    code: b.code,
    booking: { _id: b._id, status: b.status, skillId: b.skillId, skillName: b.skillName ?? '', preferredDate: b.preferredDate },
    startedAt: isoTime(start?.from),
    entries: entries.map((e) => entryView(e, result.sealed)),
    photos: photos.filter((p) => String(p.booking) === String(b._id)).map((p) => photoView(b, p, viewer, now)),
    payments: (Array.isArray(b.payments) ? b.payments : []).filter(Boolean).map(paymentView),
    check: { at: now, state: result.state, problems: result.problems.map(problemView), waiting: result.waiting, before: result.before },
    receipt: receipt ? { text: receipt, n, code: codeOf(entries.find((e) => e.n === n)?.entryHash) } : null,
  };
}
export const problemView = ({ code, n, key, part }) => ({ code, ...(n === undefined ? {} : { n }), ...(key ? { key } : {}), ...(part ? { part } : {}) });
