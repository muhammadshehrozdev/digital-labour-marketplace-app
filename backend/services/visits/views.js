// What each person may see of the arrivals (Module 10). One function per viewer, explicit field lists only.
//
//                                         worker                 customer             admin
//   the code                              never                  yes, while accepted  never
//   days, times, proof, end               yes                    yes                  yes
//   near / far / cannot tell              yes (his own phone)    NO (1)               yes
//   why there was no code                 no                     NO (1)               yes
//   his safety list                       yes                    NO (1)               yes
//   wrong tries, when the code was shown  only: how many left    only: locked         yes
//   the saved place                       only: is there one     only: is there one   when it was saved and deleted
//   a safety report                       only his own           only his or her own  yes
//   (1) a weak signal must not turn the customer against the worker
// A coordinate is in none of them: the query does not even load it.
import { itemsFor } from '../../config/safety.js';
import { CODE_TRIES } from './code.js';
import { codeLocked, needsCheckIn, openDay, questionDay, showsCode, visitActions } from './rules.js';

const endView = (e) => (e ? { at: e.at, pressedAt: e.pressedAt, late: e.late === true, how: e.how } : null);
const checklistView = (d) => { const c = d.checklists?.at(-1); return c ? { at: c.at, answers: c.answers.map(({ item, answer }) => ({ item, answer })) } : null; };
const saysView = (s) => (s ? { here: s.here, at: s.at } : null);
const common = (d, open) => ({ day: d.day, at: d.arrival.at, pressedAt: d.arrival.pressedAt, late: d.arrival.late === true, by: d.arrival.by, proof: d.arrival.proof, provenAt: d.arrival.provenAt ?? null, open: open?.day === d.day, end: endView(d.end) });
const hasPlace = (v) => Boolean(v.placeSavedAt && !v.placeDeletedAt);

function forWorker(visit, open) {
  return {
    days: visit.days.map((d) => ({ ...common(d, open), place: d.arrival.place ?? null, customerSays: saysView(d.customerSays), checklist: checklistView(d) })),
    codeTriesLeft: Math.max(0, CODE_TRIES - visit.codeTries), codeLocked: codeLocked(visit), placeSaved: hasPlace(visit),
  };
}

function forCustomer(b, visit, open, now) {
  const shown = showsCode(b, visit, now);
  return {
    code: shown ? (visit.code ?? null) : null, codeLocked: shown && codeLocked(visit), placeSaved: hasPlace(visit), question: questionDay(b, visit, now),
    days: visit.days.map((d) => ({ ...common(d, open), customerSays: saysView(d.customerSays) })),
  };
}

function forAdmin(visit, open) {
  return {
    days: visit.days.map((d) => ({
      ...common(d, open), place: d.arrival.place ?? null, placeAt: d.arrival.placeAt ?? null, noCode: d.arrival.noCode ?? null, provenBy: d.arrival.provenBy ?? null,
      customerSays: d.customerSays ? { ...saysView(d.customerSays), noAt: d.customerSays.noAt ?? null } : null, checklist: checklistView(d),
    })),
    wrongTries: visit.codeTries, codeShownAt: visit.codeShownAt ?? null, placeSavedAt: visit.placeSavedAt ?? null, placeDeletedAt: visit.placeDeletedAt ?? null,
  };
}

// ---- reports ----
export const reportForPerson = (r) => ({ _id: r._id, code: r.code, kind: r.kind, text: r.text ?? '', at: r.at, status: r.status, closedAt: r.closedAt ?? null, reply: r.reply ? { code: r.reply.code, note: r.reply.note ?? '' } : null });
export const reportForAdmin = (r) => ({ ...reportForPerson(r), user: r.user, role: r.role, seenAt: r.seenAt ?? null, booking: { _id: r.booking, code: r.bookingCode } });

// The Module 10 fields of GET /api/bookings/:id and of the admin's booking and case pages. visit: null for a booking from before Module 10.
// reports: for a person only his own, for an admin all of this booking; record: only for an admin.
export function visitFields(b, visit, { viewer, now, reports = [], record = null }) {
  const open = visit && b.status === 'accepted' ? openDay(visit.days, now) : null;
  const view = !visit ? null : viewer === 'worker' ? forWorker(visit, open) : viewer === 'customer' ? forCustomer(b, visit, open, now) : forAdmin(visit, open);
  return {
    visit: view ? { needsCheckIn: needsCheckIn(b), lastDay: b.checkIn?.lastDay ?? null, ...view } : null,
    visitActions: visitActions(b, visit, viewer, now, { openReports: reports.filter((r) => r.status !== 'closed').length }),
    safetyItems: itemsFor(b),
    safetyReports: reports.map(viewer === 'admin' ? reportForAdmin : reportForPerson),
    ...(viewer === 'admin' ? { visitRecord: record ? { state: record.state, entries: record.count, problems: record.problems } : null } : {}),
  };
}

// In lists: from the small copy on the booking only.
export const visitListView = (b) => (b.checkIn?.required ? { needsCheckIn: needsCheckIn(b), lastDay: b.checkIn.lastDay ?? null } : null);
