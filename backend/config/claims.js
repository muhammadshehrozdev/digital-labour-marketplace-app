// Module 9: the 14 claims a person can make about a booking. One list for the website, the comparison with the record and
// the evaluation. A claim is what somebody SAYS, not a proof.
//   value     'amount' (whole rupees or null), 'who' (me, other or null: only for cancelled) or null
//   opposite  the claim that says the contrary; `price` has none: two different amounts differ
const claim = (value = null, opposite = null) => Object.freeze({ value, opposite });
export const CLAIMS = Object.freeze({
  price: claim('amount'),
  asked_more: claim('amount'),
  extra_cost: claim('amount'),
  paid: claim('amount', 'not_paid'),
  not_paid: claim('amount', 'paid'),
  came: claim(null, 'not_came'),
  not_came: claim(null, 'came'),
  wrong_time: claim(),
  finished: claim(null, 'not_finished'),
  not_finished: claim(null, 'finished'),
  bad_quality: claim(),
  damage: claim(),
  cancelled: claim('who'),
  behaviour: claim(),
});
export const CLAIM_KINDS = Object.freeze(Object.keys(CLAIMS));
export const MONEY_CLAIMS = Object.freeze(CLAIM_KINDS.filter((k) => CLAIMS[k].value === 'amount'));
export const CLAIM_WHO = Object.freeze(['me', 'other']);
export const CLAIM_SOURCES = Object.freeze(['card', 'rules', 'model', 'person', 'admin']); // where a claim comes from; person, admin: added by hand
export const CLAIM_RESULTS = Object.freeze(['same', 'different', 'no_record', 'not_checked']);

export const NEW_CASE_KINDS = Object.freeze(['payment', 'quality', 'overcharge', 'damage', 'behaviour']);
export const OLD_CASE_KINDS = Object.freeze(['completion_contested', 'no_show_contested', 'cancellation_fault']); // the disputes of Module 4
export const CASE_KINDS = Object.freeze([...NEW_CASE_KINDS, ...OLD_CASE_KINDS]);

// The cards of a case: a person picks ONE, the most important thing, or "Something else" (no claim).
export const CASE_CARDS = Object.freeze({
  payment: Object.freeze(['paid', 'not_paid', 'price', 'extra_cost']),
  quality: Object.freeze(['bad_quality', 'not_finished', 'finished', 'extra_cost']),
  overcharge: Object.freeze(['asked_more', 'price', 'extra_cost']),
  damage: Object.freeze(['damage']),
  behaviour: Object.freeze(['behaviour']),
  completion_contested: Object.freeze(['finished', 'not_finished', 'not_came']),
  no_show_contested: Object.freeze(['came', 'not_came', 'wrong_time']),
  cancellation_fault: Object.freeze(['cancelled', 'not_came', 'wrong_time']),
});

// Which of the four methods the website runs: card, rules, model or both (services/dispute/claims/find.js). It stays `rules` until
// the rule for going live says something else.
export const CLAIM_METHODS = Object.freeze(['card', 'rules', 'model', 'both']);
export const LIVE_CLAIM_METHOD = 'rules';
