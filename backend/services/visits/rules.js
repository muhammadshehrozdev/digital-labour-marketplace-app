// The rules of the check-in (Module 10): who may arrive, confirm, end a day, make a new code, save the place, and
// when. PURE, in the style of services/booking/transitions.js: the caller loads the booking and its visit, and then makes ONE conditional
// update on the version that was read.
//
// The most important rule: NOBODY CAN BE LOCKED OUT. While a booking is accepted, the worker can always say that he has arrived, with or
// without a code, with or without a place; only an open day, a dispute or a "Worker did not come" comes first.
import { PROVEN, VISITS } from '../../config/visits.js';
import { itemsFor } from '../../config/safety.js';
import { addDays, addHours, pktDate } from '../booking/schedule.js';
import { CODE_TRIES } from './code.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const OK = Object.freeze({ ok: true });
const no = (code, params) => ({ ok: false, code, ...(params ? { params } : {}) });
const ms = (value) => new Date(value).getTime();

// The HTTP status of a refusal; everything that is not here is 400.
export const ACTION_CODES = Object.freeze({ FORBIDDEN: 403, ARRIVED_ALREADY: 409, VISIT_BOOKING_CLOSED: 409, VISIT_CHANGED: 409, CODE_LOCKED: 409, SAFETY_REPORT_NOT_FOUND: 404, SAFETY_REPORT_CHANGED: 409 });

// ---- the time without internet ----
// Both times come from the phone; only the time BETWEEN them counts, so a phone with a wrong clock is no problem.
// from: the press is never before this moment (accepting the booking).
export function pressTime({ pressedAt = null, sentAt = null } = {}, now, from = null) {
  if (!pressedAt || !sentAt) return { pressed: now, late: false };
  const gap = ms(sentAt) - ms(pressedAt);
  if (!(gap >= 0 && gap <= VISITS.PHONE_TIME_MAX_HOURS * HOUR)) return { pressed: now, late: true };
  return { pressed: new Date(Math.max(now.getTime() - gap, from ? ms(from) : 0)), late: gap > VISITS.LATE_MINUTES * MINUTE };
}

// ---- days ----
export const isProven = (day) => PROVEN.includes(day?.arrival.proof);
export const newestDay = (days) => days.at(-1) ?? null; // `days` is kept in the order of the days
// The day that is going on at this moment: the newest one that had begun, without an end, pressed less than 16 hours before.
export function openDay(days, at) {
  const day = days.filter((d) => ms(d.arrival.pressedAt) <= at.getTime()).at(-1);
  return day && !day.end && at.getTime() - ms(day.arrival.pressedAt) < VISITS.OPEN_DAY_HOURS * HOUR ? day : null;
}
// The open day, when a press of now belongs to it. Work goes on over midnight; but on the planned day (and later) a press is the arrival of the
// planned day, not a part of an earlier look at the work that nobody ended. Otherwise the arrival would not protect against "did not come".
const goingOn = (b, days, at) => { const open = openDay(days, at); return open && open.day < b.preferredDate && pktDate(at) >= b.preferredDate ? null : open; };
// The day that a person means now: the one that is going on, or the newest one when it is of today.
const dayNow = (b, days, at) => goingOn(b, days, at) ?? days.find((d) => d.day === pktDate(at)) ?? null;
// One look at the place on one day of our clock, whatever times a phone claims: many looks at once could work out the saved place.
export const lookedToday = (days, now) => days.some((d) => d.arrival.placeAt && ['near', 'far', 'unclear'].includes(d.arrival.place) && pktDate(d.arrival.placeAt) === pktDate(now));

// The small copy in Booking.checkIn.
export function copyOf(days) {
  if (days.length === 0) return { firstAt: null, lastDay: null, provenDay: null };
  return { firstAt: new Date(Math.min(...days.map((d) => ms(d.arrival.at)))), lastDay: newestDay(days).day, provenDay: days.filter(isProven).at(-1)?.day ?? null };
}
const time = (value) => (value ? ms(value) : null);
export const sameCopy = (a, b) => time(a?.firstAt) === time(b?.firstAt) && (a?.lastDay ?? null) === (b?.lastDay ?? null) && (a?.provenDay ?? null) === (b?.provenDay ?? null);

// An arrival that the customer confirmed, on the planned day or later: then "Worker did not come" is not possible.
export const arrivedAsPlanned = (b) => Boolean(b.checkIn?.provenDay && b.checkIn.provenDay >= b.preferredDate);
export const needsCheckIn = (b) => Boolean(b.status === 'accepted' && b.checkIn?.required && !b.checkIn.firstAt);

// ---- who may do what ----
const anyConfirmed = (b) => Boolean(b.customerConfirmedAt || b.workerConfirmedAt);
const running = (b, role, wanted) => {
  if (role !== wanted) return no('FORBIDDEN');
  if (!b.checkIn?.required) return no('VISIT_NOT_HERE'); // a booking from before Module 10
  return b.status === 'accepted' ? OK : no('VISIT_BOOKING_CLOSED');
};

// The worker: "I have arrived". -> { ok, step: 'arrive' | 'prove', day }. prove = the same day gets a better proof.
// kept: a code that waited in the phone and does not fit any more. Pressed before a report, it is kept as his word: the admin should see it.
export function canArrive(b, visit, role, pressed, { withCode = false, kept = false } = {}) {
  const may = running(b, role, 'worker');
  if (!may.ok) return may;
  if (b.dispute?.status === 'open') return no('DISPUTE_OPEN');
  const { days } = visit;
  const day = pktDate(pressed);
  const open = goingOn(b, days, pressed);
  const same = days.find((d) => d.day === day) ?? null;
  const better = [same, open].find((d) => d && !isProven(d));
  if (better) return withCode ? { ok: true, step: 'prove', day: better.day } : no('ARRIVED_ALREADY');
  if (same) return no('ARRIVED_ALREADY');
  if (open) return no('DAY_OPEN');
  if (anyConfirmed(b)) return no('ARRIVE_NOT_NOW'); // somebody has pressed "Work done": an arrival after it would be a made-up time
  if (b.noShow?.reportedAt && !withCode && !(kept && pressed < new Date(b.noShow.reportedAt))) return no('ARRIVE_ONLY_CODE');
  if (days.length >= VISITS.MAX_DAYS) return no('VISIT_DAYS_LIMIT', { max: VISITS.MAX_DAYS });
  return { ok: true, step: 'arrive', day };
}

// "Add this phone's place too": extra proof for an arrival that is confirmed already. One look per day.
export function canAddPlace(b, visit, role, now) {
  const may = running(b, role, 'worker');
  if (!may.ok) return may;
  const day = dayNow(b, visit.days, now);
  return isProven(day) && day.arrival.place === null && !lookedToday(visit.days, now) ? { ok: true, day: day.day } : no('PLACE_NOT_NOW');
}

// A minute more, because the times of two presses are worked out from two requests.
export function canEndDay(b, visit, role, pressed) {
  const may = running(b, role, 'worker');
  if (!may.ok) return may;
  const day = openDay(visit.days, pressed) ?? openDay(visit.days, new Date(pressed.getTime() + MINUTE));
  return day ? { ok: true, day: day.day } : no('DAY_NOT_OPEN');
}

export function canSendChecklist(b, visit, role) {
  const may = running(b, role, 'worker');
  if (!may.ok) return may;
  const day = newestDay(visit.days);
  if (!day || itemsFor(b).length === 0) return no('CHECKLIST_NOT_NOW');
  return day.checklists.length < VISITS.CHECKLISTS_PER_DAY ? { ok: true, day: day.day } : no('CHECKLIST_LIMIT');
}

// The customer: "Yes, the worker is here" / "No, nobody is here", or "The worker has arrived" when the worker has pressed nothing.
// -> { ok, step: 'confirm' | 'deny' | 'arrive' | 'nothing', day }
export function canAnswerArrival(b, visit, role, here, now) {
  const may = running(b, role, 'customer');
  if (!may.ok) return may;
  if (b.dispute?.status === 'open') return no('DISPUTE_OPEN');
  const last = newestDay(visit.days);
  const isNow = Boolean(last) && dayNow(b, visit.days, now)?.day === last.day;
  if (last && !isProven(last)) {
    if (!last.customerSays) return { ok: true, step: here ? 'confirm' : 'deny', day: last.day };
    if (!here) return { ok: true, step: 'nothing', day: last.day }; // "No" once more
    if (isNow) return { ok: true, step: 'confirm', day: last.day };
  }
  if (!here) return no('ARRIVAL_NOT_NOW'); // nothing to answer, or it was confirmed: a Yes never becomes a No
  if (isNow) return { ok: true, step: 'nothing', day: last.day };
  if (anyConfirmed(b)) return no('ARRIVAL_NOT_NOW');
  const today = pktDate(now);
  if (today < b.preferredDate) return no('ARRIVAL_TOO_EARLY');
  if (visit.days.length >= VISITS.MAX_DAYS) return no('VISIT_DAYS_LIMIT', { max: VISITS.MAX_DAYS });
  return { ok: true, step: 'arrive', day: today };
}
// Is there a press of the worker that waits for the customer's answer?
export const questionDay = (b, visit, now) => { const may = canAnswerArrival(b, visit, 'customer', false, now); return may.ok && may.step === 'deny' ? may.day : null; };

// The code is shown while the booking is accepted, but not while the arrival of now is confirmed: that one is used.
export const showsCode = (b, visit, now) => running(b, 'customer', 'customer').ok && !isProven(dayNow(b, visit.days, now));
export const codeLocked = (visit) => visit.codeTries >= CODE_TRIES;
const madeToday = (visit, now) => (visit.codesMade?.day === pktDate(now) ? visit.codesMade.count : 0);
export const nextCodesMade = (visit, now) => ({ day: pktDate(now), count: madeToday(visit, now) + 1 });
export function canMakeCode(b, visit, role, now) {
  const may = running(b, role, 'customer');
  if (!may.ok) return may;
  return madeToday(visit, now) < VISITS.NEW_CODES_PER_DAY ? OK : no('CODE_LIMIT', { max: VISITS.NEW_CODES_PER_DAY });
}
export const canChangePlace = (b, role) => running(b, role, 'customer');

// "Tell the admin": also for a booking from before Module 10. open: this person's reports of this booking that are not closed.
export function canReport(b, role, now, open = 0) {
  if (!['customer', 'worker'].includes(role)) return no('FORBIDDEN');
  if (!b.acceptedAt || (b.closedAt && now > addDays(b.closedAt, VISITS.REPORT_DAYS_AFTER_CLOSE))) return no('SAFETY_REPORT_NOT_NOW', { days: VISITS.REPORT_DAYS_AFTER_CLOSE });
  return open < VISITS.MAX_OPEN_REPORTS ? OK : no('SAFETY_REPORT_LIMIT', { max: VISITS.MAX_OPEN_REPORTS });
}

// The buttons that fit now (the server checks each one again). Separate from `actions` of the booking, which stay as they were.
export function visitActions(b, visit, role, now, { openReports = 0 } = {}) {
  const list = canReport(b, role, now, openReports).ok ? ['report'] : [];
  if (!visit) return list;
  const may = (name, result) => (result.ok ? [name] : []);
  if (role === 'worker') {
    const withCode = canArrive(b, visit, role, now, { withCode: true });
    return [
      ...(withCode.ok && withCode.step === 'arrive' ? ['arrive'] : []), ...(withCode.ok && withCode.step === 'prove' && !codeLocked(visit) ? ['add_code'] : []),
      ...may('add_place', canAddPlace(b, visit, role, now)), ...may('end_day', canEndDay(b, visit, role, now)), ...may('checklist', canSendChecklist(b, visit, role)), ...list,
    ];
  }
  if (role === 'customer') {
    const yes = canAnswerArrival(b, visit, role, true, now);
    return [
      ...(questionDay(b, visit, now) ? ['answer'] : yes.ok && yes.step !== 'nothing' ? ['say_arrived'] : []),
      ...may('new_code', showsCode(b, visit, now) ? canMakeCode(b, visit, role, now) : no('CODE_LIMIT')), ...may('place', canChangePlace(b, role)), ...list,
    ];
  }
  return list;
}

// When the daily job deletes a saved place although the booking is still open.
export const placeIsOld = (b, now) => {
  const last = [b.preferredDate, b.checkIn?.lastDay].filter(Boolean).sort().at(-1);
  return pktDate(addHours(now, -24 * VISITS.PLACE_KEEP_DAYS)) > last;
};
