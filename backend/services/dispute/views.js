// What each person may see of a case (Module 9). One function per viewer, explicit field lists only.
//
//                                         opener            other person      admin
//   opener's card, words, claims          yes               yes (1)           yes
//   other person's answer                 yes (1)           yes               yes
//   questions and replies                 only his own      only his own      all
//   recordings                            only his own      only his own      while the case is open
//   comparison, what is missing, earlier  no                no                yes
//   (1) not in a behaviour case: there only the kind, the dates and the decision
// The two people never see the comparison, so that nobody fits his words to the record.
import { CASE_CARDS } from '../../config/claims.js';
import { shortName } from '../booking/views.js';
import { isUnfinished } from './cases.js';
import { canAnswer, canDecide, canRecordFor, canWithdraw, decisionsFor, needsPerson, openActions, otherPerson } from './caseRules.js';

const claimView = ({ kind, amount, who }) => ({ kind, amount: amount ?? null, who: who ?? null });
const adminClaim = (c) => ({ ...claimView(c), words: c.words ?? [], source: c.source });
const recordingView = (r) => (r ? { _id: r._id, status: r.status, seconds: r.seconds, at: r.at } : null);
const decisionView = (d) => (d ? { result: d.result, amount: d.amount ?? null, note: d.note ?? '', at: d.at } : null);
const paymentView = (p) => (p ? { id: p.id, amount: p.amount, recordedBy: p.recordedBy } : null);

// One line for the booking page and the lists.
export const caseLine = (c, viewer) => ({
  _id: c._id, code: c.code, kind: c.kind, status: c.status, openedBy: c.openedBy, openedAt: c.openedAt, answerDueAt: c.answerDueAt, answered: Boolean(c.answer),
  payment: c.payment ? c.payment.id : null, decision: c.decision ? { result: c.decision.result, amount: c.decision.amount ?? null } : null, needsMe: viewer !== 'admin' && needsPerson(c, viewer),
});

// The Module 9 fields of GET /api/bookings/:id and of the admin's booking page.
export const caseFields = (b, cases, { viewer, now }) => ({ cases: cases.map((c) => caseLine(c, viewer)), caseActions: openActions(b, viewer, now, cases) });

const spokenFor = (part, own) => (part ? { at: part.at, card: part.card ?? null, stance: part.stance ?? null, text: part.text ?? '', claims: part.claims.map(claimView), confirmed: part.confirmed !== false, ...(own ? { recording: recordingView(part.recording) } : {}) } : null);
const base = (c, booking) => ({
  _id: c._id, code: c.code, kind: c.kind, fromDispute: c.fromDispute === true, status: c.status, openedBy: c.openedBy, openedAt: c.openedAt, answerDueAt: c.answerDueAt, closedAt: c.closedAt ?? null,
  payment: paymentView(c.payment), decision: decisionView(c.decision),
  booking: { _id: booking._id, code: booking.code, skillId: booking.skillId, skillName: booking.skillName ?? '', preferredDate: booking.preferredDate, status: booking.status },
});

// me: 'customer' or 'worker'; people: { customerName, workerName }
export function caseForPerson(c, me, { booking, people, now }) {
  const opener = me === c.openedBy;
  const hidden = c.kind === 'behaviour';
  const mine = c.questions.filter((q) => q.to === me);
  return {
    ...base(c, booking),
    me,
    otherName: me === 'customer' ? people.workerName : shortName(people.customerName),
    statement: opener || !hidden ? spokenFor(c.statement, opener) : null,
    answer: !opener || !hidden ? spokenFor(c.answer, !opener) : null,
    answered: Boolean(c.answer),
    questions: mine.map((q) => ({ _id: q._id, code: q.code ?? null, text: q.text ?? '', askedAt: q.askedAt, dueAt: q.dueAt, reply: q.reply ? { at: q.reply.at, text: q.reply.text ?? '', recording: recordingView(q.reply.recording) } : null })),
    cards: CASE_CARDS[c.kind],
    needsMe: needsPerson(c, me),
    actions: {
      answer: canAnswer(c, me).ok, withdraw: canWithdraw(c, me).ok, reply: c.status === 'open' ? mine.filter((q) => !q.reply).map((q) => q._id) : [],
      record: ['statement', ...mine.map((q) => String(q._id))].filter((target) => canRecordFor(c, target, me, now).ok),
      deleteRecording: c.status === 'open',
    },
  };
}

// Who must do something now: the admin, or a person who still has time.
export function mustAct(c, now) {
  if (c.status !== 'open') return null;
  const inTime = (date) => new Date(date).getTime() > now.getTime();
  if (!c.answer && inTime(c.answerDueAt)) return otherPerson(c.openedBy);
  return c.questions.find((q) => !q.reply && inTime(q.dueAt))?.to ?? 'admin';
}
export const canDecideNow = (c, booking, now) => c.status === 'open' && !isUnfinished(c, booking) && (c.fromDispute === true || canDecide(c, now).ok); // an old kind at once, through its own route

const spokenForAdmin = (part, open) => part && {
  at: part.at, card: part.card ?? null, stance: part.stance ?? null, text: part.text ?? '', claims: part.claims.map(adminClaim), confirmed: part.confirmed !== false, found: part.found.map(adminClaim),
  corrected: part.corrected ? part.corrected.map(adminClaim) : null, recording: part.recording ? { ...recordingView(part.recording), canHear: open && part.recording.status === 'kept' } : null,
};

// people: { customerName, workerName, workerIdCode }
export function caseForAdmin(c, { booking, people, now }) {
  const open = c.status === 'open';
  return {
    ...base(c, booking),
    people: { customer: { name: people.customerName }, worker: { name: people.workerName, workerIdCode: people.workerIdCode } },
    statement: spokenForAdmin(c.statement, open), answer: spokenForAdmin(c.answer, open),
    questions: c.questions.map((q) => ({
      _id: q._id, to: q.to, code: q.code ?? null, text: q.text ?? '', askedAt: q.askedAt, dueAt: q.dueAt,
      reply: q.reply ? { at: q.reply.at, text: q.reply.text ?? '', recording: q.reply.recording ? { ...recordingView(q.reply.recording), canHear: open && q.reply.recording.status === 'kept' } : null } : null,
    })),
    cards: CASE_CARDS[c.kind], decisions: open ? decisionsFor(c) : [], canDecide: canDecideNow(c, booking, now), mustAct: mustAct(c, now), paymentApplied: c.paymentApplied ?? null, unfinished: isUnfinished(c, booking), version: c.version,
  };
}

export const caseRow = (c, { booking, people, now }) => ({
  _id: c._id, code: c.code, bookingId: c.booking, bookingCode: c.bookingCode, kind: c.kind, status: c.status, openedBy: c.openedBy, openedAt: c.openedAt, answerDueAt: c.answerDueAt, closedAt: c.closedAt ?? null,
  customer: { name: people.customerName }, worker: { name: people.workerName }, mustAct: mustAct(c, now), canDecide: canDecideNow(c, booking, now), unfinished: isUnfinished(c, booking),
  decision: c.decision ? { result: c.decision.result, amount: c.decision.amount ?? null } : null, paymentApplied: c.paymentApplied ?? null,
});
