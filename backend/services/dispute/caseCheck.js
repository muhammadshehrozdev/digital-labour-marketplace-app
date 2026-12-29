// The sealed record of a case (Module 9): which steps a case has, and the check. PURE: the caller loads everything.
//
// A case has its OWN record, apart from the work record of the booking: the entries are made with Module 8's functions (services/record/
// entry.js, seal.js), `booking` in an entry is the case code (DC-2027-000001), and the log lines have their own action `case.sealed`. So the
// check of the work records, the receipts and the checkpoints never see them, and Module 8's files stay as they were tested.
//
//   changed     something is not what was sealed;   incomplete  a step without an entry or a seal, or a decision not yet on the payment
//   waiting     a step younger than one minute is still being sealed;   sealed  everything is right
import { ENTRY_CHANGED_CODES, ENTRY_INCOMPLETE_CODES, checkEntries, compareEntries, isYoung, same } from '../record/entryCheck.js';

export const CASE_INCOMPLETE_CODES = Object.freeze([...ENTRY_INCOMPLETE_CODES, 'decision_not_applied']);
export const CASE_CHANGED_CODES = Object.freeze([...ENTRY_CHANGED_CODES, 'case_differs', 'recording_changed', 'recording_missing', 'decision_differs']);

const claimsOf = (claims) => (claims ?? []).map(({ kind, amount, who }) => ({ kind, amount: amount ?? null, who: who ?? null }));
const wordsOf = (part) => ({ card: part.card ?? null, stance: part.stance ?? null, text: part.text ?? '' });
const otherOf = (role) => (role === 'customer' ? 'worker' : 'customer');

// Every spoken part of a case with its recording: the statement, the answer, the replies.
export const spokenParts = (c) => [
  { by: c.openedBy, target: 'statement', part: c.statement },
  ...(c.answer ? [{ by: otherOf(c.openedBy), target: 'statement', part: c.answer }] : []),
  ...(c.questions ?? []).filter((q) => q.reply).map((q) => ({ by: q.to, target: String(q._id), part: q.reply })),
];
export const recordingsOf = (c) => spokenParts(c).filter((x) => x.part?.recording).map(({ by, target, part }) => ({ by, target, recording: part.recording }));

// The steps that the case shows now, each with the content of its entry. A person's words are in the entry (the case shows them), never in the audit log.
export function caseEvents(c) {
  const events = [];
  const add = (key, eventAt, content) => events.push({ key, kind: key.split(':')[0], eventAt, content });
  add('opened', c.openedAt, {
    step: {
      by: c.openedBy, case: c.kind, booking: c.bookingCode, customer: String(c.customer), worker: String(c.workerUser), answerUntil: c.answerDueAt,
      payment: c.payment ? { id: String(c.payment.id), amount: c.payment.amount, recordedBy: c.payment.recordedBy } : null,
    },
    words: wordsOf(c.statement), claims: claimsOf(c.statement.claims),
  });
  if (c.answer) add('answer', c.answer.at, { step: { by: otherOf(c.openedBy) }, words: wordsOf(c.answer), claims: claimsOf(c.answer.claims) });
  for (const q of c.questions ?? []) {
    add(`question:${q._id}`, q.askedAt, { question: { to: q.to, code: q.code ?? null, text: q.text ?? '' } });
    if (q.reply) add(`reply:${q._id}`, q.reply.at, { reply: { by: q.to, text: q.reply.text ?? '' } });
  }
  for (const { by, target, recording: r } of recordingsOf(c)) add(`recording:${r._id}`, r.at, { recording: { by, for: target, sha256: r.sha256, size: r.size, seconds: r.seconds, type: r.type } });
  if (c.status === 'withdrawn') add('withdrawn', c.closedAt, { step: { by: c.openedBy } });
  if (c.status === 'decided') add('decided', c.closedAt, { decision: { result: c.decision?.result ?? null, amount: c.decision?.amount ?? null, note: c.decision?.note ?? '', payment: c.payment ? String(c.payment.id) : null } });
  return events;
}

// c: the case; entries: its CaseEntry documents; log: its `case.sealed` lines and the lines that the entries name; booking: with its
// payments; files: { recordingId: SHA-256 of the stored bytes }; keys: the ring of public keys
export function checkCase({ c, entries = [], log = [], booking = null, files = {}, keys, now }) {
  const problems = [];
  const waiting = [];
  const add = (code, more = {}) => problems.push({ code, ...more });
  const young = (value) => isYoung(value, now);
  const list = checkEntries({ code: c.code, action: 'case.sealed', entries, log, keys, now, problems, waiting });
  compareEntries({ list, steps: caseEvents(c), differs: 'case_differs', now, problems, waiting });

  // ---- the stored recordings ----
  for (const { recording: r } of recordingsOf(c)) if (r.status === 'kept') {
    const hash = files[String(r._id)] ?? null;
    if (hash !== r.sha256) add(hash ? 'recording_changed' : 'recording_missing', { key: `recording:${r._id}` });
  }

  // ---- the decision on the payment record of the booking ----
  const onBooking = (booking?.payments ?? []).filter((p) => p.decision?.caseCode === c.code);
  const wanted = c.status === 'decided' && c.payment ? { payment: String(c.payment.id), result: c.decision.result, amount: c.decision.amount ?? null } : null;
  const fits = (p) => wanted && same(wanted, { payment: String(p._id), result: p.decision.result, amount: p.decision.amount ?? null });
  if (onBooking.some((p) => !fits(p)) || (wanted && c.paymentApplied && onBooking.length === 0)) add('decision_differs', { key: 'decided' });
  else if (wanted && onBooking.length === 0) {
    if (young(c.closedAt)) waiting.push('decided');
    else add('decision_not_applied', { key: 'decided' });
  }

  const some = (codes) => problems.some((p) => codes.includes(p.code));
  const state = some(CASE_CHANGED_CODES) ? 'changed' : some(CASE_INCOMPLETE_CODES) ? 'incomplete' : waiting.length ? 'waiting' : 'sealed';
  return { state, problems, waiting: [...new Set(waiting)], count: list.length };
}
