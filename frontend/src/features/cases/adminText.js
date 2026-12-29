// Words for the admin's side of a case (Module 9). The server sends codes and numbers only; nothing here says who is right.
import { CircleCheck, CircleDashed, CircleSlash, GitCompareArrows } from 'lucide-react';
import { priceLine } from '../wage/wageText';
import { claimText, plainClaim } from './caseText';

// what the record says about a claim: icon + words; the tones are calm on purpose (no green for "right", no red for "wrong")
export const RESULT_LOOK = Object.freeze({
  same: { tone: 'primary', icon: CircleCheck }, different: { tone: 'warning', icon: GitCompareArrows }, no_record: { tone: 'neutral', icon: CircleDashed }, not_checked: { tone: 'neutral', icon: CircleSlash },
});
// somebody else was faster: the page reads the case again, and what the admin has typed stays
const STALE = ['CASE_CHANGED', 'CASE_CLOSED', 'DISPUTE_ALREADY_DECIDED'];
export const isStale = (err) => STALE.includes(err?.response?.data?.code);
export const whoWord = (t, role) => t(`cases.admin.who.${role}`);
const agreedLine = (t, money, agreed) => (agreed ? priceLine(t, money, agreed) : t('cases.admin.why.nothing_agreed'));

const MONEY = ['price', 'asked_more', 'extra_cost', 'paid', 'not_paid'];
// the term of the agreement that belongs to a claim: the price, the day, or nothing
export function agreedFor(t, money, kind, { known, day }) {
  if (MONEY.includes(kind)) return agreedLine(t, money, known.agreed);
  return kind === 'wrong_time' ? day : t('common.empty');
}
export function reasonText(t, money, { why, by, kind, amount }, known) {
  if (['record_changed', 'record_incomplete'].includes(why)) return t('cases.admin.why.record_not_usable');
  return t(`cases.admin.why.${why}`, {
    agreed: agreedLine(t, money, known.agreed), confirmed: money(amount ?? (kind === 'extra_cost' ? known.extra : known.confirmed)), own: money(known.own[by] ?? 0), canceller: known.cancelledBy ? whoWord(t, known.cancelledBy) : '',
  });
}
export function summaryText(t, money, { type, claims: [a, b] }) {
  const say = (c) => claimText(t, money, plainClaim(c), c.by);
  if (type === 'both') return t('cases.admin.both', { claim: say(a.amount === null && b.amount !== null ? b : a) });
  if (type === 'differ') return t('cases.admin.differ', { a: whoWord(t, a.by), first: say(a), b: whoWord(t, b.by), second: say(b) });
  return t('cases.admin.one', { a: whoWord(t, a.by), claim: say(a) });
}
export function missingText(t, code) {
  const [key, who] = code.split(':');
  return t(`cases.admin.missing.${key}`, who ? { who: whoWord(t, who) } : {});
}
