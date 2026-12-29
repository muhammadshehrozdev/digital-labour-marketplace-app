// One claim against the facts of the booking (Module 9). PURE.
//
//   same         the record says the same       needs a fact that the OTHER person or BOTH made: what only the speaker entered never supports him
//   different    the record says something else  needs a fact that the SPEAKER himself or BOTH made: something missing is never "different"
//   no_record    the app has no record of this   the most frequent honest answer; it is held against nobody
//   not_checked  the work record itself is not in order
// One exception, for acts that happen in the app itself (cancelling, sending an offer): the press is the act, so it counts for both.
//
// The answer says what the RECORD says. It never says who is right, and nobody but an admin sees it.
import { PRICE_PAYMENT_KINDS } from '../../config/workTerms.js';

const answer = (result) => (why, ...refs) => ({ result, why, refs });
const same = answer('same');
const different = answer('different');
const none = answer('no_record');

const otherOf = (role) => (role === 'customer' ? 'worker' : 'customer');
export const sum = (list) => list.reduce((total, p) => total + p.amount, 0);
export const forWork = (p) => PRICE_PAYMENT_KINDS.includes(p.kind);
export const forExtra = (p) => ['materials', 'extra_work'].includes(p.kind);
const amountsOf = (t) => [t.amount, t.total, t.advance].filter((x) => Number.isFinite(x) && x > 0);
// A decision of an admin is the word of neither person: it does not confirm a claim, and its amount is not the recorder's own.
export const confirmed = (f) => f.payments.filter((p) => p.state === 'confirmed' && !p.decided); // confirmed by both people
// the payments that this person wrote down (whatever the other one answered), with the amount that he wrote, or confirmed
export const ownPayments = (f, by) => f.payments.filter((p) => (p.by === by ? p.state !== 'not_counted' : p.state === 'confirmed' && !p.decided)).map((p) => ({ ...p, amount: p.recorded ?? p.amount }));
const noPayment = (f, why) => (f.payments.some((p) => p.decided) ? none('decided_before', 'payments') : f.payments.length ? none(why, 'payments') : none('no_payment'));
const admitted = (f) => f.noShow.answer === 'admit';

function price({ amount }, by, f) {
  if (!f.agreed) return none('nothing_agreed');
  if (amount === null) return none('no_amount', 'agreement');
  if (amountsOf(f.agreed).includes(amount)) return same('agreed_amount', 'agreement');
  const old = f.older.findLast((t) => amountsOf(t).includes(amount));
  return old ? same('older_version', `agreement:${old.version}`) : different('agreed_amount', 'agreement');
}

function askedMore({ amount }, by, f) {
  const agreed = [...f.older, ...(f.agreed ? [f.agreed] : [])];
  for (const offer of [...agreed, ...f.offers].filter((t) => t.by === 'worker')) {
    const before = agreed.filter((t) => t.version < offer.version).at(-1);
    if (!before || !(offer.total > before.total)) continue;
    if (amount === null || [offer.amount, offer.total, offer.total - before.total].includes(amount)) return same('offer_in_app', `offer:${offer.version}`);
  }
  return none('said_outside');
}

function extraCost({ amount }, by, f) {
  const agreed = [...f.older, ...(f.agreed ? [f.agreed] : [])];
  const steps = agreed.slice(1).map((t, i) => ({ version: t.version, more: t.total - agreed[i].total })).filter((s) => s.more > 0);
  const step = steps.findLast((s) => amount === null || s.more === amount);
  if (step) return same('higher_agreement', `agreement:${step.version}`);
  const paid = confirmed(f).filter(forExtra);
  if (paid.length && (amount === null || sum(paid) === amount || paid.some((p) => p.amount === amount))) return same('confirmed_payment', 'payments');
  return f.payments.some((p) => p.decided && forExtra(p)) ? none('decided_before', 'payments') : none('said_outside');
}

function paid({ amount }, by, f) {
  const list = confirmed(f);
  if (list.length && (amount === null || list.some((p) => p.amount === amount) || [sum(list), sum(list.filter(forWork))].includes(amount))) return same('confirmed_payment', 'payments');
  if (by === 'worker' && amount !== null && amount < sum(ownPayments(f, by).filter(forWork))) return different('own_payment_record', 'payments');
  return noPayment(f, 'not_confirmed_or_other_amount');
}

function notPaid({ amount }, by, f) {
  const own = ownPayments(f, by).filter(forWork);
  if (own.length) {
    const said = f.agreed ? sum(own) >= f.agreed.total : amount !== null && (sum(own) === amount || own.some((p) => p.amount === amount));
    if (said) return different('own_payment_record', 'payments');
  }
  return noPayment(f, 'part_or_not_confirmed');
}

function came(claim, by, f) {
  if (f.done[otherOf(by)]) return same('other_pressed_done', `work_done:${otherOf(by)}`);
  if (by === 'worker' && admitted(f)) return different('own_admission', 'no_show');
  if (by === 'customer' && f.noShow.reported) return different('own_report', 'no_show');
  return none('nobody_confirmed');
}

function notCame(claim, by, f) {
  if (by === 'customer' && admitted(f)) return same('other_admitted', 'no_show');
  if (by === 'customer' && f.cancelledBy === 'worker') return same('other_cancelled', 'cancelled');
  if (by === 'worker' && f.noShow.reported) return same('other_reported', 'no_show');
  return f.done[by] ? different('own_press_done', `work_done:${by}`) : none('nobody_confirmed');
}

// A contest always comes after the other person's press, so it is the newer answer and is looked at first.
function finished(claim, by, f) {
  if (f.contestedBy === by) return different('own_contest', 'contest');
  if (f.done[otherOf(by)]) return same('other_pressed_done', `work_done:${otherOf(by)}`);
  if (admitted(f)) return by === 'worker' ? different('own_admission', 'no_show') : different('own_report', 'no_show');
  return none('nobody_confirmed');
}

function notFinished(claim, by, f) {
  if (f.contestedBy === otherOf(by)) return same('other_contested', 'contest');
  if (by === 'customer' && admitted(f)) return same('other_admitted', 'no_show');
  return f.done[by] ? different('own_press_done', `work_done:${by}`) : none('nobody_confirmed');
}

function cancelled({ who }, by, f) {
  if (!f.cancelledBy) return none('not_cancelled');
  const said = who === null ? f.cancelledBy : who === 'me' ? by : otherOf(by);
  return (said === f.cancelledBy ? same : different)('cancelled', 'cancelled');
}

const photosOnly = (claim, by, f) => (f.photos > 0 ? none('look_at_photos', 'photos') : none('no_photos'));

const TABLE = {
  price, asked_more: askedMore, extra_cost: extraCost, paid, not_paid: notPaid, came, not_came: notCame, finished, not_finished: notFinished, cancelled,
  wrong_time: () => none('look_at_day', 'day'), behaviour: () => none('not_in_records'), bad_quality: photosOnly, damage: photosOnly,
};

// claim: { kind, amount, who }; by: 'customer' or 'worker' (the speaker); facts: caseFacts() -> { result, why, refs }
export function compareClaim(claim, by, facts) {
  const line = TABLE[claim.kind];
  if (!line) throw new Error('unknown claim');
  if (facts.record !== 'sealed') return { result: 'not_checked', why: `record_${facts.record}`, refs: [] };
  return line({ amount: claim.amount ?? null, who: claim.who ?? null }, by, facts);
}
