// Module 10: the rules of the check-in (services/visits/rules.js) and the two refusals that they add to the booking rules. Pure, no database.
import { describe, test, expect } from 'vitest';
import {
  arrivedAsPlanned, canAddPlace, canAnswerArrival, canArrive, canEndDay, canMakeCode, canReport, canSendChecklist, copyOf, needsCheckIn, nextCodesMade, openDay, placeIsOld, pressTime,
  questionDay, sameCopy, showsCode, visitActions,
} from '../../services/visits/rules.js';
import { availableActions, canDo } from '../../services/booking/transitions.js';
import { VISITS } from '../../config/visits.js';

const HOUR = 60 * 60 * 1000;
const at = (text) => new Date(`${text}:00+05:00`); // Pakistan time
const PLANNED = '2027-01-04';
const NOON = at('2027-01-04T12:00');
const booking = (more = {}) => ({
  status: 'accepted', preferredDate: PLANNED, scheduledStart: at('2027-01-04T09:00'), acceptedAt: at('2027-01-03T10:00'), skillId: 'elec_wiring', category: 'electrical_solar',
  customerConfirmedAt: null, workerConfirmedAt: null, noShow: {}, dispute: {}, checkIn: { required: true, firstAt: null, lastDay: null, provenDay: null }, ...more,
});
const old = (more = {}) => { const { checkIn, ...b } = booking(more); return checkIn && b; };
const day = (when, proof = 'word', more = {}) => {
  const moment = at(when);
  return { day: when.slice(0, 10), arrival: { at: moment, pressedAt: moment, by: 'worker', proof, place: null, ...(more.arrival ?? {}) }, customerSays: null, checklists: [], end: null, ...more, ...(more.arrival ? { arrival: { at: moment, pressedAt: moment, by: 'worker', proof, place: null, ...more.arrival } } : {}) };
};
const visit = (days = [], more = {}) => ({ version: 0, codeTries: 0, codesMade: null, days, ...more });
const code = (result) => (result.ok ? 'ok' : result.code);

describe('"Work done" of the worker needs an arrival', () => {
  const done = (b, role = 'worker') => code(canDo('confirm_done', b, role, NOON));
  test('without an arrival: refused, and the button is not offered', () => {
    expect(done(booking())).toBe('CHECK_IN_REQUIRED');
    expect(availableActions(booking(), 'worker', NOON)).toEqual(['cancel']);
  });
  test('with one: allowed, whatever its proof was', () => expect(done(booking({ checkIn: { required: true, firstAt: NOON, lastDay: PLANNED, provenDay: null } }))).toBe('ok'));
  test('the customer never needs one', () => expect(done(booking(), 'customer')).toBe('ok'));
  test('after the "Work done" of the customer the worker does not need one', () => expect(done(booking({ customerConfirmedAt: NOON }))).toBe('ok'));
  test('a booking from before Module 10 behaves as before', () => {
    expect(done(old())).toBe('ok');
    expect(availableActions(old(), 'worker', NOON)).toEqual(['cancel', 'confirm_done']);
  });
  test('needsCheckIn: only an accepted booking of the new kind without an arrival', () => {
    expect([booking(), old(), booking({ status: 'completed' }), booking({ checkIn: { required: true, firstAt: NOON } })].map(needsCheckIn)).toEqual([true, false, false, false]);
  });
});

describe('"Worker did not come"', () => {
  const report = (provenDay, now = NOON) => canDo('report_no_show', booking({ checkIn: { required: true, firstAt: NOON, lastDay: PLANNED, provenDay } }), 'customer', now);
  test('not after a confirmed arrival on the planned day or later; the answer names the day', () => {
    expect(report(PLANNED)).toEqual({ ok: false, code: 'NO_SHOW_ARRIVED', params: { date: PLANNED } });
    expect(code(report('2027-01-05'))).toBe('NO_SHOW_ARRIVED');
  });
  test('an arrival before the planned day (a look at the work) does not count, an unconfirmed one neither', () => {
    expect(code(report('2027-01-03'))).toBe('ok');
    expect(code(report(null))).toBe('ok');
  });
  test('an old booking as before', () => expect(code(canDo('report_no_show', old(), 'customer', NOON))).toBe('ok'));
  test('arrivedAsPlanned', () => expect([booking(), old(), booking({ checkIn: { provenDay: PLANNED } })].map(arrivedAsPlanned)).toEqual([false, false, true]));
});

describe('the time without internet', () => {
  const press = (minutesAgo, clock = 0) => pressTime({ pressedAt: new Date(NOON.getTime() - minutesAgo * 60000 + clock), sentAt: new Date(NOON.getTime() + clock) }, NOON, at('2027-01-04T08:00'));
  test('only the time between the two counts: a wrong clock of the phone is no problem', () => {
    const right = { pressed: at('2027-01-04T09:00'), late: true };
    expect([press(180), press(180, 3 * 365 * 24 * HOUR), press(180, -40 * 24 * HOUR)]).toEqual([right, right, right]);
  });
  test('late means more than 10 minutes', () => {
    expect(press(10)).toEqual({ pressed: at('2027-01-04T11:50'), late: false });
    expect(press(11).late).toBe(true);
  });
  test('negative, or more than 72 hours: the time of now, and late', () => {
    expect(press(-1)).toEqual({ pressed: NOON, late: true });
    expect(press(73 * 60)).toEqual({ pressed: NOON, late: true });
    expect(pressTime({ pressedAt: new Date(NOON.getTime() - 72 * HOUR), sentAt: NOON }, NOON)).toEqual({ pressed: new Date(NOON.getTime() - 72 * HOUR), late: true });
  });
  test('never before the booking was accepted', () => expect(press(300)).toEqual({ pressed: at('2027-01-04T08:00'), late: true }));
  test('without times: now', () => {
    expect(pressTime({}, NOON)).toEqual({ pressed: NOON, late: false });
    expect(pressTime({ pressedAt: 'x', sentAt: NOON }, NOON)).toEqual({ pressed: NOON, late: true });
  });
});

describe('an open day', () => {
  const evening = day('2027-01-04T20:00');
  test('goes on over midnight, for less than 16 hours', () => {
    expect(openDay([evening], at('2027-01-05T02:00'))).toBe(evening);
    expect(openDay([evening], at('2027-01-05T11:59'))).toBe(evening);
    expect(openDay([evening], at('2027-01-05T12:00'))).toBeNull();
  });
  test('not after its end, and not before it began', () => {
    expect(openDay([{ ...evening, end: { at: NOON } }], at('2027-01-04T21:00'))).toBeNull();
    expect(openDay([evening], at('2027-01-04T19:00'))).toBeNull();
    expect(openDay([], NOON)).toBeNull();
  });
});

describe('"I have arrived"', () => {
  const arrive = (b, days = [], { withCode = false, when = NOON, role = 'worker' } = {}) => canArrive(b, visit(days), role, when, { withCode });
  test('any time after "accept", also before the agreed day and at the end of the work', () => {
    for (const when of ['2027-01-03T10:00', '2027-01-04T09:00', '2027-01-09T23:30']) expect(arrive(booking(), [], { when: at(when) })).toEqual({ ok: true, step: 'arrive', day: when.slice(0, 10) });
  });
  test('the day is the day in Pakistan', () => expect(arrive(booking(), [], { when: new Date('2027-01-04T19:30:00Z') }).day).toBe('2027-01-05'));
  test('only the worker, only this kind of booking, only while it is accepted', () => {
    expect(code(arrive(booking(), [], { role: 'customer' }))).toBe('FORBIDDEN');
    expect(code(arrive(old()))).toBe('VISIT_NOT_HERE');
    expect(code(arrive(booking({ status: 'cancelled' })))).toBe('VISIT_BOOKING_CLOSED');
    expect(code(arrive(booking({ dispute: { status: 'open' } })))).toBe('DISPUTE_OPEN');
  });
  test('not after "Work done" of anybody', () => {
    expect(code(arrive(booking({ customerConfirmedAt: NOON })))).toBe('ARRIVE_NOT_NOW');
    expect(code(arrive(booking({ workerConfirmedAt: NOON })))).toBe('ARRIVE_NOT_NOW');
  });
  test('after "Worker did not come" only with the code', () => {
    const b = booking({ noShow: { reportedAt: NOON } });
    expect(code(arrive(b))).toBe('ARRIVE_ONLY_CODE');
    expect(code(arrive(b, [], { withCode: true }))).toBe('ok');
  });
  test('one arrival a day; the day before must be ended first, or be 16 hours old', () => {
    expect(code(arrive(booking(), [day('2027-01-04T08:00')]))).toBe('ARRIVED_ALREADY');
    expect(code(arrive(booking(), [day('2027-01-04T22:00', 'code')], { when: at('2027-01-05T09:00') }))).toBe('DAY_OPEN');
    expect(code(arrive(booking(), [day('2027-01-03T19:00', 'code')]))).toBe('ok');
    expect(code(arrive(booking(), [{ ...day('2027-01-03T22:00'), end: { at: NOON } }]))).toBe('ok');
  });
  test('the same day can get the code later; also after midnight, while the day goes on; never the other way round', () => {
    expect(arrive(booking(), [day('2027-01-04T08:00', 'place')], { withCode: true })).toEqual({ ok: true, step: 'prove', day: PLANNED });
    expect(arrive(booking(), [day('2027-01-04T20:00')], { withCode: true, when: at('2027-01-05T01:00') })).toEqual({ ok: true, step: 'prove', day: PLANNED });
    for (const proof of ['code', 'customer']) expect(code(arrive(booking(), [day('2027-01-04T08:00', proof)], { withCode: true }))).toBe('ARRIVED_ALREADY');
  });
  test('on the planned day a new day begins, although a look at the work on the evening before was never ended (also just after midnight)', () => {
    for (const withCode of [true, false]) for (const when of ['2027-01-04T00:30', '2027-01-04T09:05']) for (const proof of ['word', 'code']) {
      expect(arrive(booking(), [day('2027-01-03T18:00', proof)], { withCode, when: at(when) })).toEqual({ ok: true, step: 'arrive', day: PLANNED });
    }
    expect(arrive(booking(), [day('2027-01-03T08:00')], { withCode: true, when: at('2027-01-03T21:00') })).toEqual({ ok: true, step: 'prove', day: '2027-01-03' }); // not before that day
    expect(arrive(booking(), [day('2027-01-04T18:00')], { withCode: true, when: at('2027-01-05T09:05') })).toEqual({ ok: true, step: 'prove', day: PLANNED }); // later days as before
  });
  test('a code that waited in the phone and does not fit any more is kept as his word, also after a report, when the press was before it', () => {
    const b = booking({ noShow: { reportedAt: NOON } });
    const kept = (when) => canArrive(b, visit([]), 'worker', at(when), { kept: true });
    expect(kept('2027-01-04T09:05')).toEqual({ ok: true, step: 'arrive', day: PLANNED });
    expect(code(kept('2027-01-04T12:30'))).toBe('ARRIVE_ONLY_CODE');
  });
  test('an arrival that waited in the phone can be older than the newest day', () => {
    expect(arrive(booking(), [day('2027-01-05T09:00', 'customer')], { when: at('2027-01-04T09:00') })).toEqual({ ok: true, step: 'arrive', day: PLANNED });
  });
  test('60 days at most, and "Work done" stays possible then', () => {
    const days = Array.from({ length: VISITS.MAX_DAYS }, (_, i) => ({ ...day('2027-01-04T08:00'), day: new Date(Date.UTC(2027, 0, 4 + i)).toISOString().slice(0, 10), end: { at: NOON } }));
    expect(canArrive(booking(), visit(days), 'worker', at('2027-06-01T09:00'))).toEqual({ ok: false, code: 'VISIT_DAYS_LIMIT', params: { max: 60 } });
    expect(code(canArrive(booking(), visit(days.slice(1)), 'worker', at('2027-06-01T09:00')))).toBe('ok');
  });
});

describe('the end of the day, the list, the place of the phone', () => {
  test('ends the open day only', () => {
    expect(canEndDay(booking(), visit([day('2027-01-04T08:00')]), 'worker', NOON)).toEqual({ ok: true, day: PLANNED });
    expect(code(canEndDay(booking(), visit([]), 'worker', NOON))).toBe('DAY_NOT_OPEN');
    expect(code(canEndDay(booking(), visit([day('2027-01-04T08:00')]), 'customer', NOON))).toBe('FORBIDDEN');
    expect(code(canEndDay(booking(), visit([day('2027-01-04T08:00')]), 'worker', at('2027-01-05T00:00')))).toBe('DAY_NOT_OPEN');
  });
  test('two presses from the phone may be some seconds apart in the wrong order', () => expect(code(canEndDay(booking(), visit([day('2027-01-04T12:00')]), 'worker', new Date(NOON.getTime() - 5000)))).toBe('ok'));
  test('the safety list: after an arrival, ten times, only when the work has one', () => {
    const v = (n) => visit([{ ...day('2027-01-04T08:00'), checklists: Array(n).fill({}) }]);
    expect([code(canSendChecklist(booking(), v(0), 'worker')), code(canSendChecklist(booking(), v(10), 'worker')), code(canSendChecklist(booking(), visit([]), 'worker'))]).toEqual(['ok', 'CHECKLIST_LIMIT', 'CHECKLIST_NOT_NOW']);
    expect(code(canSendChecklist(booking({ skillId: 'dom_childcare', category: 'domestic_work' }), v(0), 'worker'))).toBe('CHECKLIST_NOT_NOW');
  });
  test('the place can be added to a confirmed arrival, one look a day', () => {
    const add = (d) => code(canAddPlace(booking(), visit([d]), 'worker', NOON));
    expect(add(day('2027-01-04T08:00', 'code'))).toBe('ok');
    expect(add(day('2027-01-04T08:00', 'word'))).toBe('PLACE_NOT_NOW');
    expect(add(day('2027-01-04T08:00', 'code', { arrival: { place: 'unclear' } }))).toBe('PLACE_NOT_NOW');
    expect(add({ ...day('2027-01-02T08:00', 'code'), end: { at: NOON } })).toBe('PLACE_NOT_NOW');
  });
});

describe('the answer of the customer', () => {
  const answer = (days, here, { b = booking(), now = NOON, role = 'customer' } = {}) => canAnswerArrival(b, visit(days), role, here, now);
  const word = (more) => ({ ...day('2027-01-04T08:00'), ...more });
  test('Yes or No for the newest day that is not confirmed, also on the next day', () => {
    expect(answer([word()], true)).toEqual({ ok: true, step: 'confirm', day: PLANNED });
    expect(answer([word()], false)).toEqual({ ok: true, step: 'deny', day: PLANNED });
    expect(answer([word({ end: { at: NOON } })], true, { now: at('2027-01-05T10:00') })).toEqual({ ok: true, step: 'confirm', day: PLANNED });
  });
  test('a No can become a Yes, a Yes never a No', () => {
    const said = word({ customerSays: { here: false, at: NOON } });
    expect(answer([said], true)).toEqual({ ok: true, step: 'confirm', day: PLANNED });
    expect(answer([said], false).step).toBe('nothing');
    expect(code(answer([day('2027-01-04T08:00', 'customer')], false))).toBe('ARRIVAL_NOT_NOW');
    expect(answer([day('2027-01-04T08:00', 'customer')], true).step).toBe('nothing');
  });
  test('"The worker has arrived" without a press of the worker: from the planned day on', () => {
    expect(answer([], true)).toEqual({ ok: true, step: 'arrive', day: PLANNED });
    expect(code(answer([], true, { now: at('2027-01-03T12:00') }))).toBe('ARRIVAL_TOO_EARLY');
    expect(code(answer([], false))).toBe('ARRIVAL_NOT_NOW');
    expect(answer([word({ customerSays: { here: false, at: NOON }, end: { at: NOON } })], true, { now: at('2027-01-05T10:00') })).toEqual({ ok: true, step: 'arrive', day: '2027-01-05' });
  });
  test('on the planned day "The worker has arrived" means today, although an earlier look at the work was never ended', () => {
    const now = at('2027-01-04T09:05');
    expect(answer([day('2027-01-03T18:00', 'customer')], true, { now })).toEqual({ ok: true, step: 'arrive', day: PLANNED });
    expect(answer([day('2027-01-03T18:00', 'word', { customerSays: { here: false, at: NOON } })], true, { now })).toEqual({ ok: true, step: 'arrive', day: PLANNED });
    expect(answer([day('2027-01-03T18:00')], true, { now })).toEqual({ ok: true, step: 'confirm', day: '2027-01-03' }); // the page asks about that day first, with its date
    expect(showsCode(booking(), visit([day('2027-01-03T18:00', 'code')]), now)).toBe(true);
  });
  test('only the customer, not in a dispute, not after "Work done" (there is nothing to answer then)', () => {
    expect(code(answer([word()], true, { role: 'worker' }))).toBe('FORBIDDEN');
    expect(code(answer([word()], true, { b: booking({ dispute: { status: 'open' } }) }))).toBe('DISPUTE_OPEN');
    expect(code(answer([], true, { b: booking({ customerConfirmedAt: NOON }) }))).toBe('ARRIVAL_NOT_NOW');
  });
  test('also after a report: the customer may correct it', () => expect(answer([], true, { b: booking({ noShow: { reportedAt: NOON } }) }).step).toBe('arrive'));
  test('questionDay: only a press that waits for an answer', () => {
    expect(questionDay(booking(), visit([word()]), NOON)).toBe(PLANNED);
    expect(questionDay(booking(), visit([word({ customerSays: { here: false, at: NOON } })]), NOON)).toBeNull();
    expect(questionDay(booking(), visit([]), NOON)).toBeNull();
  });
});

describe('the code', () => {
  test('is shown while the booking is accepted, not while the arrival of now is confirmed, and again the next day', () => {
    const v = visit([{ ...day('2027-01-04T08:00', 'code'), end: { at: NOON } }]);
    expect([showsCode(booking(), visit([]), NOON), showsCode(booking(), v, NOON), showsCode(booking(), v, at('2027-01-05T08:00'))]).toEqual([true, false, true]);
    expect([showsCode(booking({ status: 'completed' }), visit([]), NOON), showsCode(old(), visit([]), NOON)]).toEqual([false, false]);
  });
  test('five new codes a day', () => {
    let v = visit([]);
    for (let i = 0; i < 5; i += 1) { expect(code(canMakeCode(booking(), v, 'customer', NOON))).toBe('ok'); v = { ...v, codesMade: nextCodesMade(v, NOON) }; }
    expect(canMakeCode(booking(), v, 'customer', NOON)).toEqual({ ok: false, code: 'CODE_LIMIT', params: { max: 5 } });
    expect(code(canMakeCode(booking(), v, 'customer', at('2027-01-05T00:00')))).toBe('ok');
    expect(code(canMakeCode(booking(), v, 'worker', NOON))).toBe('FORBIDDEN');
  });
});

describe('copy, report, old places, buttons', () => {
  test('the copy on the booking: first arrival (our time), newest day, newest confirmed day', () => {
    const days = [day('2027-01-04T08:00', 'code'), day('2027-01-05T09:00'), day('2027-01-06T09:00')];
    expect(copyOf(days)).toEqual({ firstAt: at('2027-01-04T08:00'), lastDay: '2027-01-06', provenDay: PLANNED });
    expect(copyOf([])).toEqual({ firstAt: null, lastDay: null, provenDay: null });
    expect(sameCopy(copyOf(days), { required: true, firstAt: at('2027-01-04T08:00').toISOString(), lastDay: '2027-01-06', provenDay: PLANNED })).toBe(true);
    expect(sameCopy(copyOf(days), booking().checkIn)).toBe(false);
  });
  test('tell the admin: from accepting until 14 days after the end, three open ones, also on an old booking', () => {
    expect(code(canReport(old(), 'worker', NOON))).toBe('ok');
    expect(code(canReport(booking({ acceptedAt: null }), 'worker', NOON))).toBe('SAFETY_REPORT_NOT_NOW');
    expect(code(canReport(booking(), 'customer', NOON, 3))).toBe('SAFETY_REPORT_LIMIT');
    const closed = booking({ status: 'completed', closedAt: NOON });
    expect([14 * 24, 14 * 24 + 1].map((h) => code(canReport(closed, 'worker', new Date(NOON.getTime() + h * HOUR))))).toEqual(['ok', 'SAFETY_REPORT_NOT_NOW']);
  });
  test('a saved place is old seven days after the planned day or the last arrival', () => {
    expect([placeIsOld(booking(), at('2027-01-11T23:00')), placeIsOld(booking(), at('2027-01-12T00:00'))]).toEqual([false, true]);
    expect(placeIsOld(booking({ checkIn: { lastDay: '2027-01-08' } }), at('2027-01-12T00:00'))).toBe(false);
  });
  test('the buttons of both people on the way', () => {
    const w = (days, more, b = booking()) => visitActions(b, visit(days, more), 'worker', NOON);
    const c = (days, more, b = booking()) => visitActions(b, visit(days, more), 'customer', NOON);
    expect(w([])).toEqual(['arrive', 'report']);
    expect(w([day('2027-01-04T08:00')])).toEqual(['add_code', 'end_day', 'checklist', 'report']);
    expect(w([day('2027-01-04T08:00')], { codeTries: 5 })).toEqual(['end_day', 'checklist', 'report']);
    expect(w([], { codeTries: 5 })).toEqual(['arrive', 'report']); // locked: he can still go on without the code
    expect(w([day('2027-01-04T08:00', 'code')])).toEqual(['add_place', 'end_day', 'checklist', 'report']);
    expect(c([])).toEqual(['say_arrived', 'new_code', 'place', 'report']);
    expect(c([day('2027-01-04T08:00')])).toEqual(['answer', 'new_code', 'place', 'report']);
    expect(c([day('2027-01-04T08:00', 'code')])).toEqual(['place', 'report']);
    expect(visitActions(old(), null, 'worker', NOON)).toEqual(['report']);
    expect(visitActions(booking(), visit([]), 'admin', NOON)).toEqual([]);
  });
});
