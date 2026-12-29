// Helpers for the Module 10 tests: arrivals of a booking over HTTP, at a time that the test chooses (only `Date` is replaced, nothing waits).
// Synthetic accounts and made-up places, in-memory MongoDB.
import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import mongoose from 'mongoose';
import JobVisit from '../../models/JobVisit.js';
import VisitEntry from '../../models/VisitEntry.js';
import { pktDate } from '../../services/booking/schedule.js';
import { signSession } from '../../services/session.js';
import { checkVisitOf } from '../../services/visits/visitRecord.js';
import { api } from './api.js';
import { acceptedBooking } from './module4.js';
import { get, post } from './module8.js';

const HOUR = 60 * 60 * 1000;
const FIRST = pktDate(new Date(Date.now() + 2 * 24 * HOUR)); // the planned day of the tests
export const dayOf = (n) => pktDate(new Date(Date.parse(`${FIRST}T12:00:00+05:00`) + (n - 1) * 24 * HOUR)); // 1 = the planned day, 0 = the day before
export const when = (n, time) => new Date(`${dayOf(n)}T${time}:00+05:00`); // Pakistan time

export const travel = (n, time) => vi.useFakeTimers({ toFake: ['Date'], now: when(n, time) });
// A login lasts eight hours; the tests travel for days.
export const login = (...people) => people.forEach((who) => { who.cookie = `dlm_session=${signSession({ _id: who.user._id, role: who.user.role, tokenVersion: 0 })}`; });

// A booking for day 1 at 09:00, accepted on the day before at 10:00.
export async function planned(app, customer, worker, extra = {}) {
  travel(0, '10:00');
  login(customer, worker);
  return acceptedBooking(app, customer, worker, { preferredDate: dayOf(1), timeSlot: 'morning', ...extra });
}

export const checkIn = (app, who, id, body = {}) => post(app, who, `/api/bookings/${id}/check-in`, { clientId: randomUUID(), ...(body.code || body.noCode || body.reading ? {} : { noCode: 'nobody_home' }), ...body });
export const endDay = (app, who, id, body = {}) => post(app, who, `/api/bookings/${id}/day-end`, { clientId: randomUUID(), ...body });
export const answerArrival = (app, who, id, here) => post(app, who, `/api/bookings/${id}/arrival`, { here });
export const newArrivalCode = (app, who, id) => post(app, who, `/api/bookings/${id}/arrival-code`);
export const savePlace = (app, who, id, reading) => post(app, who, `/api/bookings/${id}/work-place`, { reading });
export const deletePlace = (app, who, id) => api(app, who.cookie).delete(`/api/bookings/${id}/work-place`);
export const sendList = (app, who, id, answers) => post(app, who, `/api/bookings/${id}/checklist`, { answers });
export const tellAdmin = (app, who, id, body = {}) => post(app, who, `/api/bookings/${id}/safety-reports`, { kind: 'danger', text: '', ...body });

export const bookingFor = async (app, who, id) => (await get(app, who, `/api/bookings/${id}`)).body.booking;
export const codeFor = async (app, customer, id) => (await bookingFor(app, customer, id)).visit.code;
export const wrong = (code) => String((Number(code) + 1) % 10000).padStart(4, '0');

export const visitOf = (id) => JobVisit.findOne({ booking: id }).select('+code +place').lean();
export const rawVisit = (id, change) => JobVisit.collection.updateOne({ booking: new mongoose.Types.ObjectId(String(id)) }, change);
export const visitKeys = async (code) => (await VisitEntry.find({ booking: code }).sort({ n: 1 }).lean()).map((e) => e.key);
export const visitCheck = async (id, now = new Date(Date.now() + 2 * 60 * 1000)) => (await checkVisitOf(id, { now })).result;

// made-up places in Islamabad
export const HOME = { lat: 33.6844, lon: 73.0479, radius: 15 };
export const NEAR = { lat: 33.68445, lon: 73.04795, radius: 20 };
export const FAR = { lat: 33.5651, lon: 73.0169, radius: 20 };
export const ROUGH = { lat: 33.6846, lon: 73.0481, radius: 900 };
