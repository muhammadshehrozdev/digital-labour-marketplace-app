// One case of Module 9: a problem with a booking, told by both people, decided by an admin.
// The steps and their rules are in services/dispute/caseRules.js; every step is ONE conditional update on `version`.
// `text` holds a person's own words. In a behaviour case the other person never gets them (services/dispute/views.js).
import mongoose from 'mongoose';
import { CASE_KINDS, CLAIM_KINDS, CLAIM_SOURCES, CLAIM_WHO } from '../config/claims.js';
import { ALL_CASE_DECISIONS, CASE_STATUSES, DISPUTES, READY_QUESTIONS, RECORDING_TYPES, STANCES } from '../config/disputes.js';

const { ObjectId } = mongoose.Schema.Types;
const PEOPLE = ['customer', 'worker'];
const orNull = (values) => ({ type: String, enum: [...values, null], default: null });
const sub = (fields, options = { _id: false }) => new mongoose.Schema(fields, options);

const claimSchema = sub({
  kind: { type: String, enum: CLAIM_KINDS, required: true },
  amount: { type: Number, min: 1, max: DISPUTES.AMOUNT_MAX, default: null },
  who: orNull(CLAIM_WHO), // only `cancelled`
  words: { type: [String], default: [] }, // the words of the text that were found, for marking them
  source: { type: String, enum: CLAIM_SOURCES, required: true },
});
// The bytes are in the evidence storage; when they are gone (by the person or by time) the facts stay.
const recordingSchema = sub({
  _id: { type: ObjectId, auto: true },
  at: { type: Date, required: true },
  type: { type: String, enum: RECORDING_TYPES, required: true },
  sha256: { type: String, required: true },
  size: { type: Number, required: true },
  seconds: { type: Number, min: 0, max: DISPUTES.RECORDING_SECONDS, required: true }, // what the browser said
  status: { type: String, enum: ['kept', 'deleted'], default: 'kept' },
  fileId: { type: ObjectId, default: null },
  removedAt: { type: Date, default: null },
  removedBy: orNull([...PEOPLE, 'system']),
});
// What one person said: the opener's statement, the other person's answer.
const spokenSchema = sub({
  at: { type: Date, required: true },
  card: orNull(CLAIM_KINDS), // null = "Something else"
  stance: orNull(STANCES), // only in an answer
  text: { type: String, trim: true, maxlength: DISPUTES.TEXT_MAX, default: '' },
  claims: { type: [claimSchema], default: [] }, // what the person confirmed
  confirmed: { type: Boolean, default: true }, // false: made from an old dispute's note, nobody has asked the person
  found: { type: [claimSchema], default: [] }, // what the server found in the words, kept apart to measure it later
  asked: { type: [claimSchema], default: [] }, // "Did you also say this?": the questions that he answered, Yes or No, for a later measurement. Never leaves the server.
  corrected: { type: [claimSchema], default: null }, // what an admin made of it, if he did
  recording: { type: recordingSchema, default: null },
});
const questionSchema = sub({
  to: { type: String, enum: PEOPLE, required: true },
  code: orNull(READY_QUESTIONS), // a ready question, shown in each person's own language; or
  text: { type: String, trim: true, maxlength: DISPUTES.QUESTION_MAX, default: '' }, // the admin's own words
  askedAt: { type: Date, required: true },
  askedBy: { type: ObjectId, ref: 'User', required: true },
  dueAt: { type: Date, required: true },
  reply: { type: sub({ at: { type: Date, required: true }, text: { type: String, trim: true, maxlength: DISPUTES.TEXT_MAX, default: '' }, recording: { type: recordingSchema, default: null } }), default: null },
}, {});

const caseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, maxlength: 20 }, // DC-2027-000001
    booking: { type: ObjectId, ref: 'Booking', required: true },
    bookingCode: { type: String, required: true, maxlength: 20 },
    customer: { type: ObjectId, ref: 'User', required: true },
    workerUser: { type: ObjectId, ref: 'User', required: true },
    kind: { type: String, enum: CASE_KINDS, required: true },
    key: { type: String, required: true, maxlength: 60 }, // caseKey(): the kind, for a payment with its record's id
    fromDispute: { type: Boolean, default: false }, // one of the three old kinds: opened and decided through Module 4's routes
    openedBy: { type: String, enum: PEOPLE, required: true },
    status: { type: String, enum: CASE_STATUSES, default: 'open' },
    openedAt: { type: Date, required: true },
    answerDueAt: { type: Date, required: true },
    closedAt: { type: Date, default: null },
    payment: { type: sub({ id: { type: ObjectId, required: true }, amount: { type: Number, required: true }, recordedBy: { type: String, enum: PEOPLE, required: true } }), default: null }, // the payment record it is about
    statement: { type: spokenSchema, required: true },
    answer: { type: spokenSchema, default: null },
    questions: { type: [questionSchema], default: [] },
    decision: {
      type: sub({
        result: { type: String, enum: ALL_CASE_DECISIONS, required: true }, amount: { type: Number, min: 1, max: DISPUTES.AMOUNT_MAX, default: null },
        note: { type: String, trim: true, maxlength: DISPUTES.NOTE_MAX, default: '' }, at: { type: Date, required: true }, by: { type: ObjectId, ref: 'User', default: null },
      }),
      default: null,
    },
    countedAgainst: { type: ObjectId, ref: 'User', default: null }, // for "earlier decisions" (admins only)
    paymentApplied: { type: Boolean, default: null }, // is the decision on the payment record? null = there is nothing to write
    version: { type: Number, min: 0, default: 0 }, // +1 on every change
    synthetic: { type: Boolean }, // demo data only
  },
  { timestamps: true },
);

caseSchema.index({ code: 1 }, { unique: true });
caseSchema.index({ booking: 1, key: 1 }, { unique: true });
caseSchema.index({ booking: 1 }, { unique: true, partialFilterExpression: { status: 'open', fromDispute: false } });
caseSchema.index({ status: 1, openedAt: 1 });
caseSchema.index({ countedAgainst: 1, closedAt: -1 });

export default mongoose.model('DisputeCase', caseSchema);
