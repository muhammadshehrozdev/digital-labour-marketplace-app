// The arrivals of one booking (Module 10): one document per booking, one entry in `days` per day of work. This is
// the truth; Booking.checkIn is a small copy for the rules. Every step is ONE conditional update on `version`.
//
// PRIVATE: `code` (only the customer ever sees it) and `place` (only compared on the server, shown to nobody). Both have select: false, so
// a query that does not ask for them by name never loads them. The place of the worker's phone is compared and forgotten: there is no field for it.
import mongoose from 'mongoose';
import { CODE_DID_NOT_FIT, NO_CODE_REASONS, PLACE_RESULTS, PROOFS } from '../config/visits.js';
import { SAFETY_ITEM_IDS } from '../config/safety.js';

const { Schema } = mongoose;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PEOPLE = ['worker', 'customer'];
const clientId = { type: String, maxlength: 40, default: null }; // the page's own number of a press: the same press twice is one step

const arrivalSchema = new Schema(
  {
    at: { type: Date, required: true }, // our time
    pressedAt: { type: Date, required: true }, // what the phone says
    late: { type: Boolean, default: false },
    by: { type: String, enum: PEOPLE, required: true },
    proof: { type: String, enum: PROOFS, required: true },
    noCode: { type: String, enum: [...NO_CODE_REASONS, CODE_DID_NOT_FIT, null], default: null },
    clientId,
    place: { type: String, enum: [...PLACE_RESULTS, null], default: null }, // never a distance, never a coordinate
    placeAt: { type: Date, default: null }, // when the phone was looked at; = `at` when it was part of the arrival
    placeClientId: clientId,
    provenAt: { type: Date, default: null }, // only when a better proof came later
    provenBy: { type: String, enum: [...PEOPLE, null], default: null },
    provenClientId: clientId,
  },
  { _id: false }
);
const customerSaysSchema = new Schema({ here: { type: Boolean, required: true }, at: { type: Date, required: true }, noAt: { type: Date, default: null } }, { _id: false }); // noAt: when he or she said No first
const checklistSchema = new Schema(
  { at: { type: Date, required: true }, answers: { type: [new Schema({ item: { type: String, enum: SAFETY_ITEM_IDS, required: true }, answer: { type: String, enum: ['done', 'not_possible'], required: true } }, { _id: false })], required: true } },
  { _id: false }
);
const endSchema = new Schema(
  { at: { type: Date, required: true }, pressedAt: { type: Date, required: true }, late: { type: Boolean, default: false }, how: { type: String, enum: ['pressed', 'work_done'], required: true }, clientId },
  { _id: false }
);
const daySchema = new Schema(
  {
    day: { type: String, required: true, match: DAY }, // the day in Pakistan of the press
    arrival: { type: arrivalSchema, required: true },
    customerSays: { type: customerSaysSchema, default: null },
    checklists: { type: [checklistSchema], default: [] }, // the last one counts; the earlier ones stay, because each has its sealed entry
    end: { type: endSchema, default: null },
  },
  { _id: false }
);

const visitSchema = new Schema(
  {
    booking: { type: Schema.Types.ObjectId, ref: 'Booking', required: true },
    bookingCode: { type: String, required: true, maxlength: 20 },
    customer: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    worker: { type: Schema.Types.ObjectId, ref: 'WorkerProfile', required: true },
    workerUser: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    version: { type: Number, min: 0, default: 0 },
    code: { type: String, match: /^\d{4}$/, select: false },
    codeTries: { type: Number, min: 0, default: 0 },
    codeShownAt: { type: Date, default: null }, // when the customer's page first showed THIS code on or after the planned day
    codesMade: { type: new Schema({ day: { type: String, match: DAY }, count: { type: Number, min: 0 } }, { _id: false }), default: null }, // "Make a new code", today
    place: { type: new Schema({ lat: { type: Number, required: true }, lon: { type: Number, required: true }, radius: { type: Number, required: true } }, { _id: false }), select: false },
    placeSavedAt: { type: Date, default: null },
    placeDeletedAt: { type: Date, default: null },
    days: { type: [daySchema], default: [] },
    synthetic: { type: Boolean }, // demo data only (no default on purpose)
  },
  { timestamps: true, versionKey: false }
);
visitSchema.index({ booking: 1 }, { unique: true });
visitSchema.index({ placeSavedAt: 1 }, { partialFilterExpression: { place: { $exists: true } } }); // the daily deleting of saved places

export default mongoose.model('JobVisit', visitSchema);
