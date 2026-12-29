// The steps of the check-in in the database (Module 10). The rules are in rules.js. Order of every step: the visit (the truth, ONE conditional
// update on the version that was read) -> the small copy on the booking -> the seal -> the notification. The last three never stop a step; a
// copy that is missing after a crash is repaired the next time somebody opens the booking or presses "Work done".
//
// PRIVACY: a place is only a value in memory here. It is compared and forgotten. It is never in a log line, an error, a seal or a notification.
import { randomInt } from 'node:crypto';
import mongoose from 'mongoose';
import Booking from '../../models/Booking.js';
import JobVisit from '../../models/JobVisit.js';
import { CODE_DID_NOT_FIT, VISITS } from '../../config/visits.js';
import { itemsFor } from '../../config/safety.js';
import { httpError } from '../../utils/httpError.js';
import { applyStep } from '../booking/lifecycle.js';
import { bookingParams } from '../booking/notify.js';
import { notify } from '../notifications.js';
import { CODE_TRIES, newCode, sameCode } from './code.js';
import { forgetVisit, quietly } from './forget.js';
import { placeResult } from './place.js';
import {
  ACTION_CODES, canAddPlace, canAnswerArrival, canArrive, canChangePlace, canEndDay, canMakeCode, canSendChecklist, copyOf, lookedToday, nextCodesMade, openDay, pressTime, sameCopy,
} from './rules.js';
import { checklistKey } from './visitCheck.js';
import { sealVisitStep } from './visitRecord.js';

const trusted = (value) => mongoose.trusted(value);
export const refuse = (code, params) => httpError(ACTION_CODES[code] ?? 400, code, params);
export const must = (result) => { if (!result.ok) throw refuse(result.code, result.params); return result; };
const freshCode = () => newCode(randomInt);

// ---- the visit of a booking ----
const HIDDEN = '+code +place';
const read = (b, fields = '') => JobVisit.findOne({ booking: b._id }).select(fields).lean();
// Made at "accept"; also here when it is missing (a stop of the server in between). Two requests at once make one.
export async function ensureVisit(b, fields = '') {
  if (!b.checkIn?.required) return null;
  const found = await read(b, fields);
  if (found || b.status !== 'accepted') return found;
  try {
    await JobVisit.create({ booking: b._id, bookingCode: b.code, customer: b.customer, worker: b.worker, workerUser: b.workerUser, code: freshCode(), ...(b.synthetic ? { synthetic: true } : {}) });
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }
  return read(b, fields);
}

// ---- the small copy on the booking ----
// Days are only ever added, so the copy only grows: a slower request can never write an older one over it.
const copyChange = (visit) => {
  const { firstAt, lastDay, provenDay } = copyOf(visit.days);
  return { set: { 'checkIn.firstAt': firstAt }, max: { 'checkIn.lastDay': lastDay, ...(provenDay ? { 'checkIn.provenDay': provenDay } : {}) } };
};
// Repairs a copy that a stop of the server left behind. -> the booking as it is now
export async function withCopy(b, visit) {
  if (!visit?.days.length || b.status !== 'accepted' || sameCopy(copyOf(visit.days), b.checkIn)) return b;
  const { set, max } = copyChange(visit);
  return (await Booking.findOneAndUpdate({ _id: b._id, status: 'accepted' }, { $set: set, $max: max }, { returnDocument: 'after', runValidators: true }).lean()) ?? b;
}
export async function repaired(b) {
  return (await quietly('the copy', b, async () => withCopy(b, await read(b)))) ?? b;
}

// The booking after a step that is a line of its timeline. null: it was closed in this moment.
const withLine = (b, visit, { by, reason, now }) => applyStep(b, { ...copyChange(visit), by, reason, now });

// ---- one step ----
// make(visit) checks the rules and answers the change, { done: visit } when there is nothing to do, or { again: true } to read once more.
// Another step was faster: read again and ask the rules again.
async function step(b, make, fields = HIDDEN) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const visit = await ensureVisit(b, fields);
    if (!visit) throw refuse(b.checkIn?.required ? 'VISIT_BOOKING_CLOSED' : 'VISIT_NOT_HERE');
    const change = await make(visit);
    if (change.again) continue;
    if (change.done) return { visit: change.done, change };
    const updated = await JobVisit.findOneAndUpdate({ _id: visit._id, version: visit.version, ...(change.expect ?? {}) }, { ...change.update, $inc: { version: 1 } }, {
      returnDocument: 'after', runValidators: true, ...(change.day ? { arrayFilters: [{ 'd.day': change.day }] } : {}),
    }).lean();
    if (updated) return { visit: updated, change };
  }
  throw refuse('VISIT_CHANGED');
}
const dayOf = (visit, day) => visit.days.find((d) => d.day === day);
const pushDay = (day) => ({ $push: { days: { $each: [day], $sort: { day: 1 } } } });
const inDay = (fields) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [`days.$[d].${k}`, v]));

const tell = (user, type, b, reasonCode) => notify(user, type, bookingParams(b, { reasonCode }));

// ---- the place of the worker's phone: one look, one word ----
function look(visit, now, { reading = null, readingProblem = null }) {
  if (reading && lookedToday(visit.days, now)) return null;
  if (reading) return visit.place ? placeResult(visit.place, reading) : 'no_saved_place';
  return ['denied', 'failed'].includes(readingProblem) ? 'no_reading' : null; // "No" to the question is nobody's business
}

// ---- the code ----
// First take a try, then compare with the code of that very moment: a hundred requests at the same moment have five tries together.
async function tryCode(visit, given) {
  const tried = await JobVisit.findOneAndUpdate({ _id: visit._id, codeTries: trusted({ $lt: CODE_TRIES }) }, { $inc: { codeTries: 1 } }, { returnDocument: 'after' }).select('+code').lean();
  if (!tried?.code) return { right: false, left: 0 };
  return { right: sameCode(given, tried.code), left: CODE_TRIES - tried.codeTries, code: tried.code };
}
// A code is used once: after EVERY confirmed arrival, also after a "Yes" of the customer, there is another one.
const usedCode = (old) => {
  let code = freshCode();
  while (code === old) code = freshCode();
  return { code, codeTries: 0, codeShownAt: null };
};

// POST check-in with a code or with a reason why there is none.
export async function arrive({ b, now, clientId, code = null, noCode = null, pressedAt, sentAt, reading, readingProblem }) {
  const { pressed, late } = pressTime({ pressedAt, sentAt }, now, b.acceptedAt);
  const mine = (visit) => visit.days.find((d) => [d.arrival.clientId, d.arrival.provenClientId].includes(clientId));
  let tried = null; // one press of a person is one try, however often this server reads again
  const { visit, change } = await step(b, async (v) => {
    const same = mine(v);
    if (same) return { done: v, day: same.day };
    let may = must(canArrive(b, v, 'worker', pressed, { withCode: Boolean(code) }));
    if (code && !tried) {
      tried = await tryCode(v, code);
      return { again: true }; // what was read before the try can be older than the try
    }
    const right = Boolean(tried?.right) && tried.code === v.code; // not the same any more: it was used or changed in this moment
    if (code && !right) {
      if (!late) throw refuse(tried.left < 1 ? 'CODE_LOCKED' : 'CODE_WRONG', { n: tried.left });
      may = must(canArrive(b, v, 'worker', pressed, { kept: true })); // it waited in the phone: it is kept as his word, never lost
    }
    const at = { at: now, pressedAt: pressed };
    if (may.step === 'prove') {
      return { step: 'prove', day: may.day, expect: { code: v.code }, update: { $set: { ...inDay({ 'arrival.proof': 'code', 'arrival.provenAt': now, 'arrival.provenBy': 'worker', 'arrival.provenClientId': clientId }), ...usedCode(v.code) } } };
    }
    const place = look(v, now, { reading, readingProblem });
    const arrival = {
      ...at, late, by: 'worker', proof: right ? 'code' : place === 'near' ? 'place' : 'word', noCode: right ? null : (noCode ?? CODE_DID_NOT_FIT), clientId, place, placeAt: place ? now : null,
      placeClientId: null, provenAt: null, provenBy: null, provenClientId: null,
    };
    return { step: 'arrive', newDay: may.day, ...(right ? { expect: { code: v.code } } : {}), update: { ...pushDay({ day: may.day, arrival, customerSays: null, checklists: [], end: null }), ...(right ? { $set: usedCode(v.code) } : {}) } };
  });
  const day = change.day ?? change.newDay;
  const { proof, place, noCode: reason } = dayOf(visit, day).arrival;
  const result = { day, proof, place, codeDidNotFit: reason === CODE_DID_NOT_FIT };
  if (change.done) return { b: await withCopy(b, visit), result };
  let after;
  if (change.step === 'arrive') {
    after = await withLine(b, visit, { by: 'worker', reason: 'arrived', now });
    await sealVisitStep(b, { visit }, `arrived:${day}`, now);
  } else {
    after = await withCopy(b, visit);
    await sealVisitStep(b, { visit }, `confirmed:${day}`, now);
  }
  if (after) await tell(b.customer, 'worker_arrived', b, proof === 'code' ? 'confirmed' : 'please_confirm');
  return { b: after, result };
}

// The same route without code and reason: "Add this phone's place too", after a confirmed arrival. One look per day.
export async function addPlace({ b, now, clientId, reading }) {
  const { visit, change } = await step(b, (v) => {
    const same = v.days.find((d) => d.arrival.placeClientId === clientId);
    if (same) return { done: v, day: same.day };
    const { day } = must(canAddPlace(b, v, 'worker', now));
    return { day, update: { $set: inDay({ 'arrival.place': look(v, now, { reading }), 'arrival.placeAt': now, 'arrival.placeClientId': clientId }) } };
  });
  if (!change.done) await sealVisitStep(b, { visit }, `place:${change.day}`, now);
  const { proof, place } = dayOf(visit, change.day).arrival;
  return { b: await withCopy(b, visit), result: { day: change.day, proof, place, codeDidNotFit: false } };
}

export async function endDay({ b, now, clientId, pressedAt, sentAt }) {
  const { pressed, late } = pressTime({ pressedAt, sentAt }, now, b.acceptedAt);
  const { visit, change } = await step(b, (v) => {
    const same = v.days.find((d) => d.end?.clientId === clientId);
    if (same) return { done: v, day: same.day };
    const { day } = must(canEndDay(b, v, 'worker', pressed));
    const start = new Date(dayOf(v, day).arrival.pressedAt);
    return { day, update: { $set: inDay({ end: { at: now, pressedAt: pressed < start ? start : pressed, late, how: 'pressed', clientId } }) } };
  }, '');
  if (change.done) return { b: await withCopy(b, visit) };
  const after = await withLine(b, visit, { by: 'worker', reason: 'day_ended', now });
  await sealVisitStep(b, { visit }, `ended:${change.day}`, now);
  return { b: after };
}

// The worker pressed "Work done": that is the end of an open day too. Never stops "Work done".
export const endDayByWorkDone = (b, now) => quietly('the end of the day', b, async () => {
  if (!b.checkIn?.required) return;
  const { visit, change } = await step(b, (v) => {
    const day = openDay(v.days, now);
    return day ? { day: day.day, update: { $set: inDay({ end: { at: now, pressedAt: now, late: false, how: 'work_done', clientId: null } }) } } : { done: v };
  }, '');
  if (!change.done) await sealVisitStep(b, { visit }, `ended:${change.day}`, now);
});

export async function sendChecklist({ b, now, answers }) {
  const allowed = itemsFor(b);
  if (answers.some((a) => !allowed.includes(a.item))) throw refuse('CHECKLIST_INVALID');
  const text = (list) => JSON.stringify([...list].map(({ item, answer }) => [item, answer]).sort());
  const { visit, change } = await step(b, (v) => {
    const last = v.days.at(-1)?.checklists.at(-1);
    if (last && text(last.answers) === text(answers)) return { done: v }; // the same press twice
    const { day } = must(canSendChecklist(b, v, 'worker'));
    return { day, update: { $push: { 'days.$[d].checklists': { at: now, answers } } } };
  }, '');
  if (!change.done) await sealVisitStep(b, { visit }, checklistKey(change.day, dayOf(visit, change.day).checklists.length), now);
  return { b };
}

// ---- the customer ----
export async function answerArrival({ b, now, here }) {
  const { visit, change } = await step(b, (v) => {
    const may = must(canAnswerArrival(b, v, 'customer', here, now));
    if (may.step === 'nothing') return { done: v };
    if (may.step === 'arrive') {
      const arrival = { at: now, pressedAt: now, late: false, by: 'customer', proof: 'customer', noCode: null, clientId: null, place: null, placeAt: null, placeClientId: null, provenAt: null, provenBy: null, provenClientId: null };
      return { step: 'arrive', newDay: may.day, update: { ...pushDay({ day: may.day, arrival, customerSays: { here: true, at: now, noAt: null }, checklists: [], end: null }), $set: usedCode(v.code) } };
    }
    const noAt = here ? (dayOf(v, may.day).customerSays?.noAt ?? null) : now;
    const says = { customerSays: { here, at: now, noAt } };
    return { step: may.step, day: may.day, update: { $set: { ...inDay(here ? { ...says, 'arrival.proof': 'customer', 'arrival.provenAt': now, 'arrival.provenBy': 'customer' } : says), ...(here ? usedCode(v.code) : {}) } } };
  });
  if (change.done) return { b: await withCopy(b, visit) };
  const day = change.day ?? change.newDay;
  let after = b;
  if (change.step === 'arrive') after = await withLine(b, visit, { by: 'customer', reason: 'arrived', now });
  else if (change.step === 'confirm') after = await withCopy(b, visit);
  await sealVisitStep(b, { visit }, `${{ arrive: 'arrived', confirm: 'confirmed', deny: 'denied' }[change.step]}:${day}`, now);
  await tell(b.workerUser, 'arrival_answered', b, here ? 'yes' : 'no');
  return { b: after };
}

export async function makeNewCode({ b, now }) {
  await step(b, (v) => {
    must(canMakeCode(b, v, 'customer', now));
    return { update: { $set: { ...usedCode(v.code), codesMade: nextCodesMade(v, now) } } };
  });
  return { b };
}

const five = (x) => Math.round(x * 1e5) / 1e5; // about one metre
export async function savePlace({ b, now, reading }) {
  must(canChangePlace(b, 'customer'));
  if (reading.radius > VISITS.SAVED_RADIUS_MAX) throw refuse('PLACE_TOO_ROUGH');
  await step(b, () => ({ update: { $set: { place: { lat: five(reading.lat), lon: five(reading.lon), radius: Math.ceil(reading.radius) }, placeSavedAt: now, placeDeletedAt: null } } }), '');
  if (!(await Booking.exists({ _id: b._id, status: 'accepted' }))) await forgetVisit(b, now); // it was closed in this moment
  return { b };
}
export async function deletePlace({ b, now }) {
  must(canChangePlace(b, 'customer'));
  await step(b, (v) => (v.place ? { update: { $unset: { place: 1 }, $set: { placeDeletedAt: now } } } : { done: v }));
  return { b };
}

// The customer's page has shown this code, on the planned day or later: an admin can see later whether the customer had it.
export const codeWasShown = (b, visit, today, now) => quietly('the time of the code', b, async () => {
  if (visit.codeShownAt || today < b.preferredDate) return;
  await JobVisit.updateOne({ _id: visit._id, code: visit.code, codeShownAt: null }, { $set: { codeShownAt: now } });
});
