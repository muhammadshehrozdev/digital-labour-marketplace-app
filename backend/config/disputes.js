// Module 9: the numbers of the cases. All of them are PROVISIONAL;
// nothing else in the code repeats a number.
import { DISPUTE_DECISIONS } from './bookingRules.js';
import { CASE_CARDS, CLAIMS } from './claims.js';

export const DISPUTES = Object.freeze({
  // who may open what, until when (services/dispute/caseRules.js)
  CASE_DAYS: 14, // after closing (bad work: after completion)
  PAYMENT_DAYS: 30, // after closing
  PAYMENT_MARK_DAYS: 14, // or this long after a payment was marked as not right, whichever is later
  // the steps
  ANSWER_DAYS: 3, // the other person's time to answer; a later answer still counts while the case is open
  QUESTION_DAYS: 3,
  QUESTIONS_PER_PERSON: 3,
  QUESTION_MAX: 300,
  TEXT_MAX: 500, // a person's own words, and a reply
  NOTE_MIN: 5,
  NOTE_MAX: 500,
  AMOUNT_MAX: 5000000,
  // recordings (services/dispute/recordings.js)
  RECORDING_SECONDS: 60,
  RECORDING_MAX_BYTES: 1.5 * 1024 * 1024,
  RECORDING_BITS_PER_SECOND: 24000,
  RECORDING_WITHIN_MINUTES: 30, // after the statement or the reply it belongs to
  RECORDING_SPACE_MB: 50, // all recordings together (the free database plan has 512 MB for everything)
  RECORDING_KEEP_DAYS: 180, // after the case was closed
  RECORDINGS_PER_DAY: 200, // how many the daily job deletes at most
  // the admin's pages
  EARLIER_MONTHS: 12, // "earlier decisions"
  PAGE_SIZE: 25,
});

export const CASE_STATUSES = Object.freeze(['open', 'decided', 'withdrawn']);
export const STANCES = Object.freeze(['agree', 'disagree']);
export const RECORDING_TYPES = Object.freeze(['audio/webm', 'audio/ogg', 'audio/mp4']);
// questions that every person reads and hears in his own language
export const READY_QUESTIONS = Object.freeze(['how_much', 'when', 'how_paid', 'what_is_wrong', 'what_is_damaged', 'what_happened']);

// What an admin can decide. The amount belongs to `other_amount` and `still_owed`.
export const PAYMENT_RESULTS = Object.freeze(['received', 'not_received', 'other_amount', 'cannot_say']); // about one payment record
export const OWED_RESULTS = Object.freeze(['still_owed', 'nothing_owed', 'cannot_say']); // there is no payment record
export const COMPLAINT_RESULTS = Object.freeze(['right', 'partly_right', 'not_right', 'cannot_say']);
export const AMOUNT_RESULTS = Object.freeze(['other_amount', 'still_owed']);
export const CASE_DECISIONS = Object.freeze([...new Set([...PAYMENT_RESULTS, ...OWED_RESULTS, ...COMPLAINT_RESULTS])]);
export const ALL_CASE_DECISIONS = Object.freeze([...CASE_DECISIONS, ...Object.values(DISPUTE_DECISIONS).flat()]);

// Everything the website needs of it, for GET /api/meta/cases (no database).
export const casesMeta = () => ({
  answerDays: DISPUTES.ANSWER_DAYS, questionMax: DISPUTES.QUESTION_MAX, textMax: DISPUTES.TEXT_MAX, noteMin: DISPUTES.NOTE_MIN, noteMax: DISPUTES.NOTE_MAX,
  recording: { seconds: DISPUTES.RECORDING_SECONDS, maxBytes: DISPUTES.RECORDING_MAX_BYTES, bitsPerSecond: DISPUTES.RECORDING_BITS_PER_SECOND, keepDays: DISPUTES.RECORDING_KEEP_DAYS, withinMinutes: DISPUTES.RECORDING_WITHIN_MINUTES },
  readyQuestions: READY_QUESTIONS,
  cards: CASE_CARDS, claims: Object.fromEntries(Object.entries(CLAIMS).map(([kind, c]) => [kind, c.value])),
});
