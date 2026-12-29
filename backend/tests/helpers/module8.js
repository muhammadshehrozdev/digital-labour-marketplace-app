// Helpers for the Module 8 tests: the record of a booking, read and changed the way an attacker with database access would do it
// (native driver, past every hook). Synthetic data, in-memory MongoDB.
import mongoose from 'mongoose';
import Booking from '../../models/Booking.js';
import WorkRecordEntry from '../../models/WorkRecordEntry.js';
import { checkBooking } from '../../services/record/record.js';
import { api } from './api.js';

export const OFFER = { amount: 2500, unit: 'job', duration: 'few_hours' };
export const FULL = { ...OFFER, materials: 'customer_buys', advance: 500, paymentTiming: 'after_work', paymentMethod: 'cash', visitCharge: 'included' };
export const get = (app, who, url) => api(app, who?.cookie).get(url);
export const post = (app, who, url, body) => api(app, who?.cookie).post(url).send(body);
export const propose = (app, who, id, body) => post(app, who, `/api/bookings/${id}/terms`, { ...FULL, ...body });
export const agree = (app, who, id, version) => post(app, who, `/api/bookings/${id}/terms/agree`, { version });

export const MINUTES = 60 * 1000;
export const soon = () => new Date(Date.now() + 2 * MINUTES); // a step is "waiting" in its first minute
export const codeOf = async (id) => (await Booking.findById(id).select('code').lean()).code;
export const entriesOf = async (id) => WorkRecordEntry.find({ booking: await codeOf(id) }).sort({ n: 1 }).lean();
export const checkOf = async (id, now = soon()) => (await checkBooking(await codeOf(id), { now })).result;
export const keysOf = async (id) => (await entriesOf(id)).map((e) => e.key);

// raw changes in the database, as an attacker makes them
export const rawBooking = (id, set) => Booking.collection.updateOne({ _id: new mongoose.Types.ObjectId(String(id)) }, set);
export const rawEntry = (filter, set) => WorkRecordEntry.collection.updateOne(filter, set);
