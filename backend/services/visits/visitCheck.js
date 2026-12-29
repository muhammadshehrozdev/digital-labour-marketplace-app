// The sealed record of the arrivals of a booking (Module 10): which steps a visit has, and the check. PURE: the caller loads everything.
//
// It is a record of its own, like that of a case (Module 9): the entries are made with Module 8's functions, `booking` in an entry is the
// booking code, and the lines in the audit log have their own action `visit.sealed`. Module 8's files, its receipts and its checkpoints never
// see it. NEVER in an entry: the code of the customer, a coordinate, a distance.
//
//   changed     something is not what was sealed;     incomplete  a step without an entry or a seal
//   waiting     a step younger than one minute is still being sealed;   sealed  everything is right;   none  there is no step yet
import { ENTRY_CHANGED_CODES, ENTRY_INCOMPLETE_CODES, checkEntries, compareEntries } from '../record/entryCheck.js';

export const VISIT_SEALED = 'visit.sealed';
const ms = (value) => new Date(value).getTime();
const later = (value, first) => Boolean(value) && ms(value) !== ms(first);

// The proof that an arrival had at the beginning: a better one that came later has its own step.
const firstProof = (a) => (a.provenAt ? (a.place === 'near' && !later(a.placeAt, a.at) ? 'place' : 'word') : a.proof);

export const checklistKey = (day, n) => `checklist:${day}${n === 1 ? '' : `:${n}`}`;
export const reportKey = (id) => `report:${id}`;

// The steps that the visit and the reports show now, each with the content of its entry: what an admin sees of this step.
export function visitEvents(visit, reports = []) {
  const events = [];
  const add = (key, eventAt, content) => events.push({ key, kind: key.split(':')[0], eventAt, content });
  for (const d of visit?.days ?? []) {
    const a = d.arrival;
    add(`arrived:${d.day}`, a.at, { step: { by: a.by, day: d.day, proof: firstProof(a), noCode: a.noCode ?? null, place: later(a.placeAt, a.at) ? null : (a.place ?? null), phoneTime: a.pressedAt, late: a.late === true } });
    if (d.customerSays?.noAt) add(`denied:${d.day}`, d.customerSays.noAt, { step: { by: 'customer', day: d.day } });
    if (a.provenAt) add(`confirmed:${d.day}`, a.provenAt, { step: { by: a.provenBy, day: d.day, proof: a.proof } });
    if (later(a.placeAt, a.at)) add(`place:${d.day}`, a.placeAt, { step: { by: 'worker', day: d.day, place: a.place } });
    (d.checklists ?? []).forEach((c, i) => add(checklistKey(d.day, i + 1), c.at, { step: { by: 'worker', day: d.day }, answers: c.answers.map(({ item, answer }) => ({ item, answer })) }));
    if (d.end) add(`ended:${d.day}`, d.end.at, { step: { by: 'worker', day: d.day, how: d.end.how, phoneTime: d.end.pressedAt, late: d.end.late === true } });
  }
  for (const r of reports) add(reportKey(r._id), r.at, { report: { code: r.code, by: r.role, kind: r.kind }, words: { text: r.text ?? '' } });
  return events;
}

export const VISIT_CHANGED_CODES = Object.freeze([...ENTRY_CHANGED_CODES, 'visit_differs']);
export function checkVisit({ code, visit, reports = [], entries = [], log = [], keys, now }) {
  const problems = [];
  const waiting = [];
  const steps = visitEvents(visit, reports);
  const list = checkEntries({ code, action: VISIT_SEALED, entries, log, keys, now, problems, waiting });
  compareEntries({ list, steps, differs: 'visit_differs', now, problems, waiting });
  const some = (codes) => problems.some((p) => codes.includes(p.code));
  const state = some(VISIT_CHANGED_CODES) ? 'changed' : some(ENTRY_INCOMPLETE_CODES) ? 'incomplete' : waiting.length ? 'waiting' : list.length ? 'sealed' : 'none';
  return { state, problems, waiting: [...new Set(waiting)], count: list.length };
}
