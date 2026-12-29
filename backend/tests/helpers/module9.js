// Helpers for the Module 9 tests: cases of a booking, over HTTP. Synthetic accounts and words, in-memory MongoDB.
import mongoose from 'mongoose';
import CaseEntry from '../../models/CaseEntry.js';
import DisputeCase from '../../models/DisputeCase.js';
import { checkCaseById } from '../../services/dispute/caseRecord.js';
import { api } from './api.js';
import { agree, get, post, propose, soon } from './module8.js';

export const WORDS = 'Zebra words that nobody else writes'; // searched for in every answer, notification and log line
export const claim = (kind, amount = null, who = null) => ({ kind, amount, who });

export const openCase = (app, who, bookingId, body = {}) => post(app, who, `/api/bookings/${bookingId}/cases`, { kind: 'quality', card: 'bad_quality', text: '', claims: [claim('bad_quality')], ...body });
export async function newCase(app, who, bookingId, body) {
  const res = await openCase(app, who, bookingId, body);
  if (res.status !== 201) throw new Error(`case failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.case;
}
export const answer = (app, who, id, body = {}) => post(app, who, `/api/cases/${id}/answer`, { stance: null, card: null, text: '', claims: [], ...body });
export const readCase = (app, who, id) => get(app, who, `/api/cases/${id}`);
export const adminCase = (app, admin, id) => get(app, admin, `/api/admin/cases/${id}`);
export const adminPatch = (app, admin, id, what, body) => api(app, admin.cookie).patch(`/api/admin/cases/${id}/${what}`).send(body);
export const adminPost = (app, admin, id, what, body) => post(app, admin, `/api/admin/cases/${id}/${what}`, body);
export const versionOf = async (id) => (await DisputeCase.findById(id).select('version').lean()).version;
export const decide = async (app, admin, id, body) => adminPatch(app, admin, id, 'decision', { note: 'Decided after reading both.', version: await versionOf(id), ...body });

export const rawCase = (id, set) => DisputeCase.collection.updateOne({ _id: new mongoose.Types.ObjectId(String(id)) }, { $set: set });
export const threeDaysLater = (id) => rawCase(id, { answerDueAt: new Date(Date.now() - 1000) }); // as if the time had passed
export const caseCheck = async (id, now = soon()) => (await checkCaseById(id, { now })).result;
export const caseKeys = async (id) => (await CaseEntry.find({ booking: (await DisputeCase.findById(id).lean()).code }).sort({ n: 1 }).lean()).map((e) => e.key);

// an agreed price, a payment that the customer wrote down and the worker marked as not right
export async function agreedPrice(app, customer, worker, id) {
  await propose(app, customer, id, { baseVersion: 0 });
  const res = await agree(app, worker, id, 1);
  if (res.status !== 200) throw new Error(`agree failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.booking;
}
export const today = () => new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10);
export async function recordPayment(app, who, id, body = {}) {
  const res = await post(app, who, `/api/bookings/${id}/payments`, { kind: 'final', amount: 2500, method: 'cash', paidOn: today(), ...body });
  if (res.status !== 201) throw new Error(`payment failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.booking.payments.at(-1)._id;
}
export async function disputedPayment(app, recorder, other, id, body) {
  const paymentId = await recordPayment(app, recorder, id, body);
  const res = await post(app, other, `/api/bookings/${id}/payments/${paymentId}/dispute`, { reason: 'not_received', note: '' });
  if (res.status !== 200) throw new Error(`dispute failed: ${res.status} ${JSON.stringify(res.body)}`);
  return paymentId;
}
