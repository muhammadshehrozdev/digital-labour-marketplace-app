// Module 9: words, pictures and small pure rules of the case screens. The server decides what may be reported, answered or
// recorded; these helpers only choose icons and dictionary keys. A claim is what somebody SAYS, never a proof.
import {
  Angry, BadgeAlert, Ban, Banknote, CalendarX, CircleCheck, CircleDashed, CircleHelp, Clock, Gavel, Hammer, HandCoins, Handshake, Hourglass, MessageCircle, MessageCircleQuestion, MessageCircleWarning, Package,
  ShieldQuestion, TrendingUp, UserCheck, UserX, Wallet, Wrench,
} from 'lucide-react';

export const NEW_KINDS = Object.freeze(['payment', 'quality', 'overcharge', 'damage', 'behaviour']);
export const KIND_ICONS = Object.freeze({
  payment: Wallet, quality: Wrench, overcharge: TrendingUp, damage: Hammer, behaviour: MessageCircleWarning, completion_contested: CircleHelp, no_show_contested: UserX, cancellation_fault: CalendarX,
});
export const CLAIM_ICONS = Object.freeze({
  price: Handshake, asked_more: TrendingUp, extra_cost: Package, paid: HandCoins, not_paid: Banknote, came: UserCheck, not_came: UserX, wrong_time: Clock, finished: CircleCheck, not_finished: CircleDashed, bad_quality: Wrench,
  damage: Hammer, cancelled: Ban, behaviour: Angry, other: MessageCircle,
});
export const STANCE_ICONS = Object.freeze({ agree: CircleCheck, disagree: CircleHelp });
const STATE_LOOK = Object.freeze({
  waiting: { tone: 'neutral', icon: Hourglass }, yourTurn: { tone: 'warning', icon: BadgeAlert }, question: { tone: 'warning', icon: MessageCircleQuestion }, admin: { tone: 'primary', icon: ShieldQuestion },
  withdrawn: { tone: 'neutral', icon: Handshake }, decided: { tone: 'success', icon: Gavel },
});
export const OTHER = 'other'; // the card "Something else": the server gets null

export const basePath = (viewer, bookingId) => `${viewer === 'worker' ? '/worker/jobs' : '/bookings'}/${bookingId}`;
export const casePath = (viewer, bookingId, caseId) => (viewer === 'admin' ? `/admin/cases/${caseId}` : `${basePath(viewer, bookingId)}/cases/${caseId}`);
export const problemPath = (viewer, bookingId, paymentId) => `${basePath(viewer, bookingId)}/problem${paymentId ? `?payment=${encodeURIComponent(paymentId)}` : ''}`;

// One claim as one plain sentence. speaker: the role of the person who said it, when somebody ELSE reads it ("I cancelled" -> "The worker
// cancelled"); left out for the person's own sentences.
export function claimText(t, money, { kind, amount = null, who = null }, speaker = null) {
  if (kind === 'cancelled' && who) {
    if (!speaker) return t(`cases.claim.cancelled_${who}`);
    const other = speaker === 'worker' ? 'customer' : 'worker';
    return t(`cases.claim.cancelled_${who === 'me' ? speaker : other}`);
  }
  return amount === null ? t(`cases.claim.${kind}`) : t(`cases.claim.${kind}_amount`, { amount: money(amount) });
}

// The words of a decision: the new kinds here, the old ones in booking.dispute.decision (they stay as they are).
const RESULTS = ['received', 'not_received', 'other_amount', 'still_owed', 'nothing_owed', 'right', 'partly_right', 'not_right', 'cannot_say'];
export const decisionText = (t, money, { result, amount = null }) => (RESULTS.includes(result) ? t(`cases.decision.${result}`, amount === null ? {} : { amount: money(amount) }) : t(`booking.dispute.decision.${result}`));
export const kindText = (t, kind) => t(`cases.kind.${kind}`);

// [dictionary key, date or null] of the one line that says where a case stands, for one of the two people.
export function stateLine(c, viewer, now = new Date()) {
  if (c.status !== 'open') return [`cases.state.${c.status}`, null];
  const mustAnswer = c.openedBy !== viewer && !c.answered;
  if (c.needsMe && mustAnswer) return ['cases.state.yourTurn', c.answerDueAt];
  if (c.needsMe) return ['cases.state.question', null];
  return c.answered || new Date(c.answerDueAt) <= now ? ['cases.state.admin', null] : ['cases.state.waiting', c.answerDueAt];
}
export const stateLook = (key) => STATE_LOOK[key.split('.').at(-1)];

// Somebody answered with the voice alone: no words, no card, nothing chosen.
export const byVoice = (part) => !part.text && !part.card && !part.stance && !part.claims?.length;

// ---- "Did we understand you right?" ----
export const sameClaim = (a, b) => a.kind === b.kind && (a.amount ?? null) === (b.amount ?? null) && (a.who ?? null) === (b.who ?? null);
export const plainClaim = ({ kind, amount = null, who = null }) => ({ kind, amount, who });
// The claims that say the contrary of each other: a copy of `opposite` in backend/config/claims.js (a test compares the two).
export const CONTRARY = Object.freeze({ paid: 'not_paid', not_paid: 'paid', came: 'not_came', not_came: 'came', finished: 'not_finished', not_finished: 'finished' });
// "Did you also say this?". question: { kind, amount, who, words }; replies: questionKey -> 'yes' | 'no'
export const questionKey = (q) => JSON.stringify([q.kind, q.amount ?? null, q.who ?? null]);
// What stands in the list before the person changes it: what the word lists found, and the questions that he answered with Yes.
export const withReplies = (found, questions, replies) => [...found, ...questions.filter((q) => replies[questionKey(q)] === 'yes').map((q) => ({ ...q, source: 'model' }))];
// What the server found, without what the person took out and with what he added by hand (one sentence of each kind; his own amount wins).
// When he changes his words and they are checked again, both stay.
export function mergeClaims(found, { removed, added }) {
  const kept = found.filter((f) => !removed.some((r) => sameClaim(r, f)) || added.some((a) => a.kind === f.kind));
  const byHand = (a, words) => ({ ...plainClaim(a), words, source: 'person' });
  return [
    ...kept.map((f) => { const own = added.find((a) => a.kind === f.kind); return own ? byHand(own, f.words) : f; }),
    ...added.filter((a) => !kept.some((f) => f.kind === a.kind)).map((a) => byHand(a, [])),
  ];
}
