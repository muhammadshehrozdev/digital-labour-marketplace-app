// A minimal Work Booking (Module 4): a customer's hire request to ONE worker.
// Every change of status is a conditional update on the expected status (409 on
// conflict) and is pushed onto statusHistory.
//
// Module 5: `region` (from the city), the price terms (`terms`, every version in
// `termsHistory`), the payment records (`payments`) and `paymentState` (a stored copy of
// paymentSummary().state for admin filters). The app never moves money. Each terms or payment step is ONE
// conditional update on `terms.version` / the record's status (409 on conflict).
//
// Module 6: `jobRequest`, `jobCode` and `jobTaskType` when the booking was sent from a customer's job
// request (POST /api/job-requests/:id/request). A snapshot of what the worker was sent. NO defaults, so bookings made
// without a job stay exactly as they were. The job's budget is never copied here (it is private to the customer).
//
// Module 8 (DONE) adds NO field here. The sealed work record is in WorkRecordEntry (made from this booking by
// services/record/events.js at every step) and the photos of the work are in WorkPhoto. Anything that changes a step that the record
// knows (terms, an answered payment, "Work done", the closing, a dispute decision) must call sealStep (services/record/record.js),
// or the check will say that the booking and its record differ.
//
// Module 9 (DONE) adds ONE field: `payments[].decision`. The cases themselves are in DisputeCase. The small `dispute` below stays
// as it was: it is what reliability needs, and the three old kinds are still opened and decided through it.
//
// Module 10 (DONE) adds ONE field: `checkIn`, a small copy for the rules, only on a booking that was accepted since then (no default:
// a booking without it behaves exactly as before). The arrivals themselves are in JobVisit, their sealed record in VisitEntry. Never a place here.
import mongoose from 'mongoose';
import {
  BOOKING_STATUSES, BOOKING_TEXT_MAX, CANCEL_REASONS, DECLINE_REASONS, DISPUTE_REASONS, DISPUTE_TYPES, TIME_SLOTS,
} from '../config/bookingRules.js';
import { OUTCOMES } from '../services/reputation/reliabilityEngine.js';
import {
  DURATIONS, MATERIALS, PAYMENT_DISPUTE_REASONS, PAYMENT_KINDS, PAYMENT_METHODS, PAYMENT_STATES, PAYMENT_STATUSES, PAYMENT_TIMINGS,
  TERMS_STATUSES, UNITS, VISIT_CHARGES, EXTRA_WORK_RULE,
} from '../config/workTerms.js';
import { PAYMENT_NOTE_MAX, TERMS_NOTE_MAX, WAGE_RULES } from '../config/wageRules.js';
import { REGION_CODES } from '../config/regions.js';
import { TASK_TYPES } from '../config/jobRules.js';
import { PAYMENT_RESULTS } from '../config/disputes.js';
import { MATCH_FACTORS, MATCH_METHODS } from '../config/matching.js';

export const ACTORS = Object.freeze(['customer', 'worker', 'system', 'admin']);
const ALL_DECISIONS = ['work_done', 'not_done_worker_fault', 'not_done_no_fault', 'no_show_confirmed', 'no_show_rejected', 'worker_fault', 'no_fault'];

const historySchema = new mongoose.Schema(
  {
    from: { type: String, default: null },
    to: { type: String, required: true },
    by: { type: String, enum: ACTORS, required: true },
    at: { type: Date, required: true },
    reason: { type: String, default: null, maxlength: 60 }, // a code, never free text
  },
  { _id: false }
);

const noShowSchema = new mongoose.Schema(
  {
    reportedAt: { type: Date, default: null },
    workerResponse: { type: String, enum: ['admit', 'dispute', 'no_answer', null], default: null },
    respondedAt: { type: Date, default: null },
  },
  { _id: false }
);

// The small dispute step: only what reliability needs (Module 9 will handle real disputes).
// A sub-schema, because a field called `type` inside a plain nested object would be misread by Mongoose.
const disputeSchema = new mongoose.Schema(
  {
    type: { type: String, enum: [...DISPUTE_TYPES, null], default: null },
    openedBy: { type: String, enum: ['customer', 'worker', null], default: null },
    reasonCode: { type: String, enum: [...DISPUTE_REASONS, null], default: null },
    note: { type: String, trim: true, maxlength: BOOKING_TEXT_MAX.note, default: '' },
    openedAt: { type: Date, default: null },
    status: { type: String, enum: ['open', 'decided', null], default: null },
    decision: { type: String, enum: [...ALL_DECISIONS, null], default: null },
    decisionNote: { type: String, trim: true, maxlength: 500, default: '' },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
  },
  { _id: false }
);

// ---- Module 5 ----
const money = (max) => ({ type: Number, min: 0, max, validate: { validator: (v) => v === null || Number.isInteger(v), message: 'whole rupees' } });
// the price fields of one version (also the snapshot in termsHistory and the copy in terms.agreed)
const priceFields = {
  amount: { ...money(WAGE_RULES.AMOUNT_MAX), default: null },
  unit: { type: String, enum: [...UNITS, null], default: null },
  quantity: { type: Number, min: 1, max: 200, default: null },
  total: { ...money(WAGE_RULES.AMOUNT_MAX * 200), default: null }, // amount x quantity, computed on the server
  duration: { type: String, enum: [...DURATIONS, null], default: null },
  materials: { type: String, enum: [...MATERIALS, null], default: null },
  advance: { ...money(WAGE_RULES.AMOUNT_MAX * 200), default: null }, // 0 = "No advance" on purpose; null = not answered
  paymentTiming: { type: String, enum: [...PAYMENT_TIMINGS, null], default: null },
  paymentMethod: { type: String, enum: [...PAYMENT_METHODS, null], default: null },
  visitCharge: { type: String, enum: [...VISIT_CHARGES, null], default: null },
  extraWork: { type: String, enum: [EXTRA_WORK_RULE, null], default: null }, // a fixed rule, not a choice
  note: { type: String, trim: true, maxlength: TERMS_NOTE_MAX, default: '' },
};
const agreedSchema = new mongoose.Schema({ ...priceFields, version: { type: Number, min: 1 }, agreedAt: { type: Date } }, { _id: false });
const termsSchema = new mongoose.Schema(
  {
    status: { type: String, enum: TERMS_STATUSES, default: 'none' },
    version: { type: Number, min: 0, default: 0 },
    proposedBy: { type: String, enum: ['customer', 'worker', null], default: null },
    proposedAt: { type: Date, default: null },
    ...priceFields, // the CURRENT version (agreed, or the change waiting for the other person)
    agreed: { type: agreedSchema, default: null }, // the last version BOTH agreed: the only part that counts
  },
  { _id: false }
);
const termsHistorySchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    by: { type: String, enum: ['customer', 'worker'], required: true },
    action: { type: String, enum: ['proposed', 'agreed'], required: true },
    at: { type: Date, required: true },
    snapshot: { type: new mongoose.Schema(priceFields, { _id: false }), default: null }, // never a phone number
  },
  { _id: false }
);
const paymentSchema = new mongoose.Schema({
  kind: { type: String, enum: PAYMENT_KINDS, required: true },
  amount: { type: Number, required: true, min: WAGE_RULES.PAYMENT_AMOUNT_MIN, max: WAGE_RULES.PAYMENT_AMOUNT_MAX, validate: { validator: Number.isInteger, message: 'whole rupees' } },
  method: { type: String, enum: PAYMENT_METHODS, required: true }, // a record only: the app moves no money
  paidOn: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // the day in Pakistan
  recordedBy: { type: String, enum: ['customer', 'worker'], required: true },
  recordedAt: { type: Date, required: true },
  status: { type: String, enum: PAYMENT_STATUSES, default: 'awaiting_confirmation' },
  respondedAt: { type: Date, default: null },
  disputeReason: { type: String, enum: [...PAYMENT_DISPUTE_REASONS, null], default: null },
  disputeNote: { type: String, trim: true, maxlength: PAYMENT_NOTE_MAX, default: '' },
  // Module 9: what an admin decided about a DISPUTED record. `status` stays as it is, because it is what the two people did and it is in
  // the sealed work record; paymentSummary.js (effectivePayment) lets the decision count. No default: a record without a decision is as before.
  decision: {
    type: new mongoose.Schema({
      result: { type: String, enum: PAYMENT_RESULTS, required: true },
      amount: { type: Number, min: WAGE_RULES.PAYMENT_AMOUNT_MIN, max: WAGE_RULES.PAYMENT_AMOUNT_MAX, default: null }, // only `other_amount`
      at: { type: Date, required: true },
      caseCode: { type: String, required: true, maxlength: 20 },
    }, { _id: false }),
  },
});

// ---- Module 7 ---- where the worker stood in "Best match" when the customer sent the job. Computed by the
// server, never shown to a worker or a customer; nine values between 0 and 1.
const matchFactorsSchema = new mongoose.Schema(Object.fromEntries(MATCH_FACTORS.map((k) => [k, { type: Number, min: 0, max: 1, required: true }])), { _id: false });
const matchSchema = new mongoose.Schema(
  {
    method: { type: String, enum: Object.keys(MATCH_METHODS), required: true },
    modelId: { type: String, maxlength: 20, default: null },
    place: { type: Number, min: 1, default: null }, // null: the worker was not in the list
    considered: { type: Number, min: 0, required: true },
    newWorkerPlace: { type: Boolean, default: false },
    factors: { type: matchFactorsSchema, default: null },
  },
  { _id: false }
);

// ---- Module 10 ---- days are 'YYYY-MM-DD' in Pakistan; provenDay: the latest day whose arrival the customer confirmed
const checkInSchema = new mongoose.Schema(
  {
    required: { type: Boolean, required: true },
    firstAt: { type: Date, default: null },
    lastDay: { type: String, match: /^\d{4}-\d{2}-\d{2}$/, default: null },
    provenDay: { type: String, match: /^\d{4}-\d{2}-\d{2}$/, default: null },
  },
  { _id: false }
);

const bookingSchema = new mongoose.Schema(
  {
    code: { type: String, required: true }, // BK-2026-000123, easy to read out on the phone
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    worker: { type: mongoose.Schema.Types.ObjectId, ref: 'WorkerProfile', required: true },
    workerUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    skillId: { type: String, required: true, maxlength: 80 },
    skillName: { type: String, trim: true, maxlength: 60, default: '' }, // copied from the worker's skill (custom skills have no taxonomy name)
    category: { type: String, default: null, maxlength: 40 },
    preferredDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // the day in Pakistan
    timeSlot: { type: String, required: true, enum: Object.keys(TIME_SLOTS) },
    scheduledStart: { type: Date, required: true }, // preferredDate + slot hour, Pakistan time, stored in UTC
    city: { type: String, required: true, trim: true, maxlength: 50 },
    area: { type: String, required: true, trim: true, maxlength: BOOKING_TEXT_MAX.area },
    description: { type: String, trim: true, maxlength: BOOKING_TEXT_MAX.description, default: '' },
    status: { type: String, enum: BOOKING_STATUSES, default: 'requested' },
    statusHistory: { type: [historySchema], default: [] },
    acceptedAt: { type: Date, default: null },
    declineReason: { type: String, enum: [...DECLINE_REASONS, null], default: null },
    cancelledBy: { type: String, enum: [...ACTORS, null], default: null },
    cancelReason: { type: String, enum: [...CANCEL_REASONS, 'no_show', 'dispute_decision', null], default: null },
    customerConfirmedAt: { type: Date, default: null },
    workerConfirmedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    completionMethod: { type: String, enum: ['both', 'auto', 'admin', null], default: null },
    noShow: { type: noShowSchema, default: () => ({}) },
    dispute: { type: disputeSchema, default: () => ({}) },
    outcome: { type: String, enum: [...OUTCOMES, null], default: null }, // the one field reliability reads
    closedAt: { type: Date, default: null },
    reviewRemindedAt: { type: Date, default: null },
    // Module 5
    region: { type: String, enum: [...REGION_CODES, null], default: null }, // from `city` at creation (config/regions.js)
    terms: { type: termsSchema, default: () => ({}) },
    termsHistory: { type: [termsHistorySchema], default: [] },
    payments: { type: [paymentSchema], default: [] },
    paymentState: { type: String, enum: PAYMENT_STATES, default: 'no_price' },
    // +1 on every terms or payment change; each such change is conditional on the value it read, so paymentState
    // is always computed from exactly the data it is stored with (a concurrent change gets 409)
    moneyVersion: { type: Number, min: 0, default: 0 },
    synthetic: { type: Boolean, default: false }, // demo data only
    // Module 6: only on bookings sent from a job request (no defaults on purpose)
    jobRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'JobRequest' },
    jobCode: { type: String, maxlength: 20 }, // JR-2026-000001
    jobTaskType: { type: String, enum: [...TASK_TYPES, null] },
    // Module 7: only on bookings sent from a job request since then (no default on purpose)
    match: { type: matchSchema },
    // Module 10: only on bookings accepted since then (no default on purpose)
    checkIn: { type: checkInSchema },
  },
  { timestamps: true }
);

bookingSchema.index({ code: 1 }, { unique: true });
bookingSchema.index({ workerUser: 1, status: 1, createdAt: -1 });
bookingSchema.index({ customer: 1, status: 1, createdAt: -1 });
bookingSchema.index({ status: 1, scheduledStart: 1 });
bookingSchema.index({ status: 1, updatedAt: 1 });
bookingSchema.index({ 'dispute.status': 1 });
// reliability and verified work history read a worker's closed bookings
bookingSchema.index({ worker: 1, closedAt: -1 });
// Module 5: the price statistics (one query per estimate), the worker's earnings, the admin Payments page
bookingSchema.index({ status: 1, skillId: 1, 'terms.agreed.unit': 1, region: 1, completedAt: -1 });
// a day or an hour may fall back to the whole trade category (services/wage/load.js)
bookingSchema.index({ status: 1, category: 1, 'terms.agreed.unit': 1, completedAt: -1 });
bookingSchema.index({ workerUser: 1, completedAt: -1 });
bookingSchema.index({ paymentState: 1, updatedAt: -1 });
// Module 6: the bookings of one job request (only bookings that have one)
bookingSchema.index({ jobRequest: 1, createdAt: -1 }, { partialFilterExpression: { jobRequest: { $exists: true } } });

export default mongoose.model('Booking', bookingSchema);
