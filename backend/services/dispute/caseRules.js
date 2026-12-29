// The rules of a case (Module 9): who may open, answer, withdraw, ask, reply, record and decide, and when.
// PURE, in the style of services/booking/transitions.js: the caller loads the booking and its cases, and then makes ONE conditional
// update on the state that was read.
//
//   open ---answer (the other person, once, also late)---> open
//   open ---question (admin) ---> reply (the person asked) ---> open
//   open ---"We solved it ourselves" (the opener, new kinds)---> withdrawn
//   open ---decision (admin: after the answer or after three days; old kinds through the old dispute route, at once)---> decided
import { NEW_CASE_KINDS } from '../../config/claims.js';
import { COMPLAINT_RESULTS, DISPUTES, OWED_RESULTS, PAYMENT_RESULTS } from '../../config/disputes.js';
import { DISPUTE_DECISIONS } from '../../config/bookingRules.js';
import { paymentSummary } from '../wage/paymentSummary.js';

const PEOPLE = ['customer', 'worker'];
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const OK = Object.freeze({ ok: true });
const no = (code, params) => ({ ok: false, code, ...(params ? { params } : {}) });
const ms = (value) => new Date(value).getTime();
export const otherPerson = (role) => (role === 'customer' ? 'worker' : 'customer');

// The HTTP status of a refusal; everything that is not here is 400.
export const ACTION_CODES = Object.freeze({
  FORBIDDEN: 403, PAYMENT_NOT_FOUND: 404, CASE_QUESTION_NOT_FOUND: 404,
  CASE_OPEN_EXISTS: 409, CASE_EXISTS: 409, CASE_CLOSED: 409, CASE_ANSWERED: 409, CASE_QUESTION_ANSWERED: 409, CASE_WAITING: 409, CASE_USE_DISPUTE: 409, CASE_RECORDING_EXISTS: 409, CASE_NO_ANSWER: 409,
});

// Part of a unique index: each kind once per booking, a payment once per record and once without a record.
export const caseKey = (kind, paymentId = null) => (paymentId ? `${kind}:${paymentId}` : kind);
// "We solved it ourselves" closes the subject only for the person who said it: a report that is made and taken back at once must
// not take the other person's way to an admin.
export const withdrawnKey = (key, role) => `${key}:withdrawn:${role}`;

const OPENERS = { payment: PEOPLE, quality: ['customer'], overcharge: ['customer'], damage: PEOPLE, behaviour: PEOPLE };
const within = (from, days, now) => (from && now.getTime() > ms(from) + days * DAY ? no('CASE_WINDOW_PASSED', { days }) : OK);

function paymentWindow(b, role, now, paymentId) {
  if (paymentId) {
    const p = (b.payments ?? []).find((x) => String(x._id) === String(paymentId));
    if (!p) return no('PAYMENT_NOT_FOUND');
    if (p.status !== 'disputed' || p.decision) return no('CASE_NOT_ALLOWED');
    if (!b.closedAt) return OK;
    const last = Math.max(ms(b.closedAt) + DISPUTES.PAYMENT_DAYS * DAY, ms(p.respondedAt) + DISPUTES.PAYMENT_MARK_DAYS * DAY);
    return now.getTime() > last ? no('CASE_WINDOW_PASSED', { days: DISPUTES.PAYMENT_DAYS }) : OK;
  }
  if (role !== 'worker') return no('FORBIDDEN'); // a customer writes down what he paid; then there is a record
  const { agreedTotal, confirmedPaid } = paymentSummary(b);
  if (b.status !== 'completed' || agreedTotal === null || confirmedPaid >= agreedTotal) return no('CASE_NOT_ALLOWED');
  return within(b.closedAt, DISPUTES.PAYMENT_DAYS, now);
}

// cases: all cases of this booking (kind, key, status, fromDispute)
export function canOpen(kind, b, role, now, { cases = [], paymentId = null } = {}) {
  if (!NEW_CASE_KINDS.includes(kind)) return no('CASE_KIND_INVALID');
  if (!OPENERS[kind].includes(role)) return no('FORBIDDEN');
  if (!b.acceptedAt) return no('CASE_NOT_ALLOWED');
  if (b.dispute?.status === 'open') return no('DISPUTE_OPEN');
  if (cases.some((c) => c.status === 'open' && !c.fromDispute)) return no('CASE_OPEN_EXISTS');
  const key = caseKey(kind, paymentId);
  if (cases.some((c) => [key, withdrawnKey(key, role)].includes(c.key))) return no('CASE_EXISTS');
  if (kind === 'payment') return paymentWindow(b, role, now, paymentId);
  if (kind === 'quality') return b.status === 'completed' ? within(b.completedAt, DISPUTES.CASE_DAYS, now) : no('CASE_NOT_ALLOWED');
  return within(b.closedAt, DISPUTES.CASE_DAYS, now);
}

// What this person can report now: the kinds (payment = without a record), and the payment records that an admin can be asked about.
export function openActions(b, role, now, cases = []) {
  if (!PEOPLE.includes(role)) return { open: [], payments: [] };
  const allowed = (kind, paymentId) => canOpen(kind, b, role, now, { cases, paymentId }).ok;
  return { open: NEW_CASE_KINDS.filter((kind) => allowed(kind)), payments: (b.payments ?? []).filter((p) => allowed('payment', p._id)).map((p) => String(p._id)) };
}

// ---- the steps ----
const isOpen = (c) => c.status === 'open';

export function canAnswer(c, role) {
  if (role !== otherPerson(c.openedBy)) return no('FORBIDDEN');
  if (!isOpen(c)) return no('CASE_CLOSED');
  return c.answer ? no('CASE_ANSWERED') : OK;
}

export function canWithdraw(c, role) {
  if (role !== c.openedBy) return no('FORBIDDEN');
  if (!isOpen(c)) return no('CASE_CLOSED');
  return c.fromDispute ? no('CASE_NOT_ALLOWED') : OK;
}

export function canAsk(c, to) {
  if (!PEOPLE.includes(to)) return no('FORBIDDEN');
  if (!isOpen(c)) return no('CASE_CLOSED');
  const max = DISPUTES.QUESTIONS_PER_PERSON;
  return c.questions.filter((q) => q.to === to).length >= max ? no('CASE_QUESTION_LIMIT', { max }) : OK;
}

const questionFor = (c, id, role) => c.questions.find((q) => String(q._id) === String(id) && q.to === role);
export function canReply(c, id, role) {
  const q = questionFor(c, id, role);
  if (!q) return no('CASE_QUESTION_NOT_FOUND');
  if (!isOpen(c)) return no('CASE_CLOSED');
  return q.reply ? no('CASE_QUESTION_ANSWERED') : OK;
}

// What a recording belongs to: this person's own statement, or his reply to a question. null = he has not said anything there.
export function spokenPart(c, target, role) {
  if (target === 'statement') return role === c.openedBy ? c.statement : c.answer;
  return questionFor(c, target, role)?.reply ?? null;
}
// Somebody who wants to answer with the voice alone has sent an answer without words: its recording has no time limit.
const wordless = (part) => !part.text && !part.card && !part.stance && !part.claims?.length;
export function canRecordFor(c, target, role, now) {
  if (target !== 'statement' && !questionFor(c, target, role)) return no('CASE_QUESTION_NOT_FOUND');
  if (!isOpen(c)) return no('CASE_CLOSED');
  const part = spokenPart(c, target, role);
  if (part?.recording) return no('CASE_RECORDING_EXISTS');
  return part && (wordless(part) || now.getTime() <= ms(part.at) + DISPUTES.RECORDING_WITHIN_MINUTES * MINUTE) ? OK : no('CASE_RECORDING_NOT_NOW');
}

export function canDecide(c, now) {
  if (!isOpen(c)) return no('CASE_CLOSED');
  if (c.fromDispute) return no('CASE_USE_DISPUTE');
  return c.answer || now.getTime() >= ms(c.answerDueAt) ? OK : no('CASE_WAITING');
}

export const needsPerson = (c, role) => isOpen(c) && ((role === otherPerson(c.openedBy) && !c.answer) || c.questions.some((q) => q.to === role && !q.reply));

// ---- the decisions ----
export function decisionsFor(c) {
  if (c.fromDispute) return DISPUTE_DECISIONS[c.kind];
  if (c.kind !== 'payment') return COMPLAINT_RESULTS;
  return c.payment ? PAYMENT_RESULTS : OWED_RESULTS;
}

const WORKER_FAULT = ['not_done_worker_fault', 'no_show_confirmed', 'worker_fault'];
// Against whom a decision counts in "earlier decisions". A complaint that was not right never counts against the person who
// complained: otherwise people would be afraid to complain.
export function countedAgainst(c, decision) {
  if (WORKER_FAULT.includes(decision)) return 'worker';
  if (decision === 'still_owed') return 'customer';
  if (decision === 'not_received') return c.payment?.recordedBy ?? null;
  return ['right', 'partly_right'].includes(decision) ? otherPerson(c.openedBy) : null;
}
