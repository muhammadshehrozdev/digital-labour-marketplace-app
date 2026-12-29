// The steps of a case in the database (Module 9). The rules are in caseRules.js. Every step: read the case, check the rule, ONE
// conditional update on the version that was read, then the seal, the audit entry (codes only, never a person's words) and the
// notification. None of those three can stop the step.
import mongoose from 'mongoose';
import Booking from '../../models/Booking.js';
import DisputeCase from '../../models/DisputeCase.js';
import { CASE_CARDS } from '../../config/claims.js';
import { AMOUNT_RESULTS, DISPUTES } from '../../config/disputes.js';
import { httpError } from '../../utils/httpError.js';
import { writeAudit } from '../audit.js';
import { bookingParams } from '../booking/notify.js';
import { nextYearlyCode } from '../codes.js';
import { notify } from '../notifications.js';
import { paymentSummary } from '../wage/paymentSummary.js';
import { answeredQuestions } from './alsoAsk.js';
import { sealCaseStep } from './caseRecord.js';
import { ACTION_CODES, canAnswer, canAsk, canDecide, canOpen, canReply, canWithdraw, caseKey, countedAgainst, decisionsFor, otherPerson, withdrawnKey } from './caseRules.js';
import { findClaims } from './claims/find.js';

const trusted = (value) => mongoose.trusted(value);
const DAY = 24 * 60 * 60 * 1000;
const inDays = (now, days) => new Date(now.getTime() + days * DAY);
const refuse = (code, params) => httpError(ACTION_CODES[code] ?? 400, code, params);
const must = (result) => { if (!result.ok) throw refuse(result.code, result.params); };

export const casesOf = (bookingId) => DisputeCase.find({ booking: bookingId }).sort({ openedAt: 1, _id: 1 }).lean();
export const userOf = (c, role) => (role === 'worker' ? c.workerUser : c.customer);

// ---- after a step: these never stop it ----
async function quietly(what, c, run) {
  try {
    await run();
  } catch (err) {
    console.error(`case ${c?.code}: ${what} failed (${err?.name ?? 'Error'})`); // never a word of a person
  }
}
async function tell(c, user, type, extra = {}) {
  await quietly('the notification', c, async () => {
    const booking = await Booking.findById(c.booking).select('code skillId skillName').lean();
    await notify(user, type, bookingParams(booking, { caseId: String(c._id), reasonCode: c.kind, ...extra }));
  });
}
const log = (c, action, { actor = null, role = 'system', toState = null, details = {} } = {}) => quietly('the log entry', c, () => writeAudit({
  actor, actorRole: role, action, targetType: 'DisputeCase', targetId: c._id, toState, details: { code: c.code, booking: c.bookingCode, kind: c.kind, ...details },
}));

// ---- what a person said ----
const sameClaim = (a, b) => a.kind === b.kind && a.amount === b.amount && a.who === b.who;
export const mustBeCard = (kind, card) => { if (card !== null && !CASE_CARDS[kind].includes(card)) throw httpError(400, 'CASE_CARD_INVALID'); };

// The server finds the claims again itself and keeps its own list; the person's list is what he confirmed.
// voice: he says it in a recording, which comes right after (a person who does not write)
// also: his answers to "Did you also say this?". A question puts nothing into the case: only a claim of his own list does, and when he
// had said Yes to it, it keeps the source `model`. `asked` is shown to nobody.
function spoken(kind, { card = null, text = '', stance = null, claims, voice = false, also = [] }, now) {
  mustBeCard(kind, card);
  if (stance && kind === 'behaviour') throw httpError(400, 'CASE_STANCE_INVALID'); // he does not see what he would agree with
  if (!card && !text && !stance && !voice && claims.length === 0) throw httpError(400, 'CASE_EMPTY');
  const found = findClaims(text, { card });
  const { asked, yes } = answeredQuestions(text, { card, found, also });
  return { at: now, card, stance, text, found, asked, claims: withSource(claims, [...found, ...yes], 'person') };
}
// A claim that is in `known` keeps where it comes from; one that was added or got another amount is by hand, and keeps the marked words.
const withSource = (claims, known, source) => claims.map(({ kind, amount = null, who = null }) => {
  const claim = { kind, amount, who };
  return known.find((k) => sameClaim(k, claim)) ?? { ...claim, words: known.find((k) => k.kind === kind)?.words ?? [], source };
});

// ---- opening ----
export async function openCase({ booking, role, actor, kind, paymentId = null, now, ...words }) {
  const statement = spoken(kind, words, now);
  const allowed = async (b) => must(canOpen(kind, b, role, now, { cases: await casesOf(b._id), paymentId }));
  await allowed(booking);
  const payment = paymentId ? booking.payments.find((p) => String(p._id) === String(paymentId)) : null;
  let c;
  try {
    c = (await DisputeCase.create({
      ...basics(booking, kind, now), code: await nextYearlyCode('caseCode', 'DC', now), key: caseKey(kind, paymentId), openedBy: role, statement,
      payment: payment ? { id: payment._id, amount: payment.amount, recordedBy: payment.recordedBy } : null,
    })).toObject();
  } catch (err) {
    if (err?.code !== 11000) throw err;
    await allowed(booking); // somebody opened one in the same moment: say which rule it is
    throw httpError(409, 'CASE_CHANGED');
  }
  await sealCaseStep(c, 'opened', now);
  await log(c, 'case.opened', { actor, role, toState: 'open' });
  await tell(c, userOf(c, otherPerson(role)), 'case_opened');
  return c;
}
const basics = (b, kind, now) => ({
  booking: b._id, bookingCode: b.code, customer: b.customer, workerUser: b.workerUser, kind, openedAt: now, answerDueAt: inDays(now, DISPUTES.ANSWER_DAYS), ...(b.synthetic ? { synthetic: true } : {}),
});

// ---- the steps ----
// rule(c) and change(c) see the case that was read. Another step was faster: read again and ask the rule again. `seen` is the version
// that an admin has looked at: then nothing is tried again, because he must see what has changed.
async function step(id, rule, change, seen = null) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const c = await DisputeCase.findById(id).lean();
    must(rule(c));
    if (seen !== null && c.version !== seen) break;
    const updated = await DisputeCase.findOneAndUpdate({ _id: c._id, version: c.version, status: 'open' }, { ...change(c), $inc: { version: 1 } }, { returnDocument: 'after', runValidators: true }).lean();
    if (updated) return updated;
  }
  throw httpError(409, 'CASE_CHANGED');
}

export async function answerCase({ c, role, actor, now, ...words }) {
  must(canAnswer(c, role));
  const answer = spoken(c.kind, words, now);
  const updated = await step(c._id, (x) => canAnswer(x, role), () => ({ $set: { answer } }));
  await sealCaseStep(updated, 'answer', now);
  await log(updated, 'case.answered', { actor, role });
  await tell(updated, userOf(updated, updated.openedBy), 'case_answered');
  return updated;
}

export async function withdrawCase({ c, role, actor, now }) {
  const updated = await step(c._id, (x) => canWithdraw(x, role), (x) => ({ $set: { status: 'withdrawn', closedAt: now, key: withdrawnKey(x.key, role) } }));
  await sealCaseStep(updated, 'withdrawn', now);
  await log(updated, 'case.withdrawn', { actor, role, toState: 'withdrawn' });
  await tell(updated, userOf(updated, otherPerson(role)), 'case_withdrawn');
  return updated;
}

export async function askQuestion({ id, to, code = null, text = '', admin, now }) {
  const question = { _id: new mongoose.Types.ObjectId(), to, code, text, askedAt: now, askedBy: admin, dueAt: inDays(now, DISPUTES.QUESTION_DAYS), reply: null };
  const updated = await step(id, (x) => canAsk(x, to), () => ({ $push: { questions: question } }));
  await sealCaseStep(updated, `question:${question._id}`, now);
  await log(updated, 'case.question', { actor: admin, role: 'admin', details: { to, question: code ?? 'own_words' } });
  await tell(updated, userOf(updated, to), 'case_question');
  return updated;
}

export async function replyToQuestion({ c, questionId, role, actor, text, now }) {
  const at = (x) => x.questions.findIndex((q) => String(q._id) === String(questionId));
  const updated = await step(c._id, (x) => canReply(x, questionId, role), (x) => ({ $set: { [`questions.${at(x)}.reply`]: { at: now, text, recording: null } } }));
  await sealCaseStep(updated, `reply:${questionId}`, now);
  await log(updated, 'case.replied', { actor, role }); // no notification: an admin has no list of them, the queue shows that it is his turn
  return updated;
}

// The admin takes out a claim that nobody said, or adds one that was missed. Kept apart from what the person confirmed.
export async function correctClaims({ id, by, claims, admin, version }) {
  const part = (c) => (c.openedBy === by ? 'statement' : 'answer');
  const rule = (c) => (c.status !== 'open' ? { ok: false, code: 'CASE_CLOSED' } : c[part(c)] ? { ok: true } : { ok: false, code: 'CASE_NO_ANSWER' });
  const updated = await step(id, rule, (c) => {
    const known = [...c[part(c)].claims, ...c[part(c)].found];
    return { $set: { [`${part(c)}.corrected`]: withSource(claims, known, 'admin') } };
  }, version);
  await log(updated, 'case.claims_corrected', { actor: admin, role: 'admin', details: { by } });
  return updated;
}

// ---- the decision of a new case ----
export async function decideCase({ id, decision: result, amount = null, note, admin, version, now }) {
  const rule = (c) => {
    const allowed = canDecide(c, now);
    if (!allowed.ok) return allowed;
    if (!decisionsFor(c).includes(result)) return { ok: false, code: 'CASE_DECISION_INVALID' };
    if (AMOUNT_RESULTS.includes(result) !== (amount !== null)) return { ok: false, code: amount === null ? 'CASE_AMOUNT_REQUIRED' : 'CASE_AMOUNT_NOT_HERE' };
    return { ok: true };
  };
  const updated = await step(id, rule, (c) => ({ $set: closing(c, { result, amount, note, by: admin }, now, c.payment ? false : null) }), version);
  await sealCaseStep(updated, 'decided', now);
  await log(updated, 'case.decided', { actor: admin, role: 'admin', toState: result });
  for (const role of ['customer', 'worker']) await tell(updated, userOf(updated, role), 'case_decided', { outcome: result, ...(amount === null ? {} : { amount }) });
  // the second write. When it fails, the case page says so, and the admin can press "Apply again".
  try {
    return await applyDecision(updated);
  } catch (err) {
    console.error(`case ${updated.code}: the decision is not on the payment record yet (${err?.name ?? 'Error'})`);
    return updated;
  }
}
function closing(c, { result, amount = null, note = '', by = null }, now, paymentApplied) {
  const against = countedAgainst(c, result);
  return { status: 'decided', closedAt: now, decision: { result, amount, note, at: now, by }, countedAgainst: against ? userOf(c, against) : null, paymentApplied };
}

// Writes the decision to the payment record of the booking: its own field, never the status, with ONE conditional update. Safe to repeat.
export async function applyDecision(c) {
  if (c.status !== 'decided' || c.paymentApplied !== false) return c;
  const { result, amount, at } = c.decision;
  const decision = { result, amount: result === 'other_amount' ? amount : null, at, caseCode: c.code };
  for (let attempt = 0; ; attempt += 1) {
    const b = await Booking.findById(c.booking).select('terms payments moneyVersion').lean();
    const payment = b.payments.find((p) => String(p._id) === String(c.payment.id));
    if (payment.decision?.caseCode === c.code) break; // written before; only the case did not know it yet
    const payments = b.payments.map((p) => (p === payment ? { ...p, decision } : p));
    const saved = await Booking.updateOne(
      { _id: b._id, moneyVersion: b.moneyVersion ?? 0, payments: trusted({ $elemMatch: { _id: payment._id, status: 'disputed', decision: null } }) },
      { $set: { 'payments.$.decision': decision, paymentState: paymentSummary({ terms: b.terms, payments }).state }, $inc: { moneyVersion: 1 } },
      { runValidators: true },
    );
    if (saved.modifiedCount === 1) {
      await log(c, 'payment.decided', { toState: result, details: { paymentId: String(payment._id) } });
      break;
    }
    if (attempt >= 4) throw httpError(409, 'CASE_CHANGED'); // somebody else writes to this booking all the time
  }
  return (await DisputeCase.findOneAndUpdate({ _id: c._id, paymentApplied: false }, { $set: { paymentApplied: true }, $inc: { version: 1 } }, { returnDocument: 'after' }).lean()) ?? DisputeCase.findById(c._id).lean();
}

// ---- the three old kinds: opened and decided through the routes of Module 4 ----
const CARD_OF = { work_not_done: 'not_finished', work_was_done: 'finished', i_did_come: 'came' };

// After an old dispute was opened. Never throws: the dispute itself is already saved.
export async function openForDispute(booking) {
  const { type, openedBy, openedAt, reasonCode, note = '' } = booking.dispute;
  const now = new Date(openedAt);
  await quietly('making the case of a dispute', { code: booking.code }, async () => {
    const wanted = CARD_OF[reasonCode] ?? null;
    const card = CASE_CARDS[type].includes(wanted) ? wanted : null;
    const found = findClaims(note, { card });
    const c = (await DisputeCase.create({
      ...basics(booking, type, now), code: await nextYearlyCode('caseCode', 'DC', now), key: caseKey(type), fromDispute: true, openedBy,
      statement: { at: now, card, text: note, found, claims: found, confirmed: false },
    })).toObject();
    await sealCaseStep(c, 'opened', now);
    await log(c, 'case.opened', { actor: userOf(c, openedBy), role: openedBy, toState: 'open' }); // no second notification: "dispute_opened" was sent
  });
}
// After an old dispute was decided. A dispute that was opened before Module 9 has no case: then there is nothing to close.
export const closeForDispute = (booking) => quietly('closing the case of a dispute', { code: booking.code }, () => closeDecided(booking));
async function closeDecided(booking) {
  const { decision, decisionNote = '', decidedAt, decidedBy, type } = booking.dispute;
  const now = new Date(decidedAt);
  const c = await DisputeCase.findOne({ booking: booking._id, key: type, fromDispute: true, status: 'open' }).lean();
  if (!c) return;
  const updated = await step(c._id, () => ({ ok: true }), (x) => ({ $set: closing(x, { result: decision, note: decisionNote, by: decidedBy }, now, null) }));
  await sealCaseStep(updated, 'decided', now);
  await log(updated, 'case.decided', { actor: decidedBy, role: 'admin', toState: decision });
}

// A decision is two writes: the case and the payment, or the old dispute and its case. When the second one failed, the queue shows the case
// as unfinished and an admin presses "Apply again". Safe to repeat.
export const isUnfinished = (c, booking) => (c.fromDispute === true ? c.status === 'open' && booking?.dispute?.type === c.kind && booking.dispute.status === 'decided' : c.status === 'decided' && c.paymentApplied === false);
export async function finishDecision(c) {
  if (!c.fromDispute) { await applyDecision(c); return; }
  const booking = await Booking.findById(c.booking).select('dispute code').lean();
  if (isUnfinished(c, booking)) await closeDecided(booking);
}

// ---- for the admin ----
export async function earlierDecisions(c, now) {
  const since = new Date(now);
  since.setUTCMonth(since.getUTCMonth() - DISPUTES.EARLIER_MONTHS);
  const rows = await DisputeCase.find({ countedAgainst: trusted({ $in: [c.customer, c.workerUser] }), closedAt: trusted({ $gte: since }), _id: trusted({ $ne: c._id }) }).select('countedAgainst kind').lean();
  const of = (user) => {
    const mine = rows.filter((r) => String(r.countedAgainst) === String(user));
    return { total: mine.length, kinds: Object.fromEntries([...Map.groupBy(mine, (r) => r.kind)].map(([kind, list]) => [kind, list.length])) };
  };
  return { customer: of(c.customer), worker: of(c.workerUser) };
}

