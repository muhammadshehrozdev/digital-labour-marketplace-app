// The claims of one statement (Module 9). PURE. One function for the website and for the evaluation.
//   card    only the card that the person picked          rules   the card and the word lists (config/claimPhrases.js)
//   model   the card and the team's own small model       both    the rules, and what the model finds that the rules did not say or deny
// The website uses LIVE_CLAIM_METHOD ('rules'). A model that cannot be used falls back to the rules with one line in the log.
import { CLAIMS, CLAIM_KINDS, LIVE_CLAIM_METHOD, MONEY_CLAIMS } from '../../../config/claims.js';
import { checkClaimModel, findByModel } from './model.js';
import { completeModelClaims, findByRules } from './rules.js';

const cardClaim = (card) => ({ kind: card, amount: null, who: null, words: [], source: 'card' });
const isMoney = (kind) => MONEY_CLAIMS.includes(kind);
const inOrder = (claims) => CLAIM_KINDS.flatMap((k) => claims.filter((c) => c.kind === k));

function usable(model, method, log) {
  try { return checkClaimModel(model); } catch { log(`Claims: method "${method}" has no usable model; using the word lists.`); return null; }
}
// of two contraries that cannot both be true ("came", "did not come") the one with the higher score stays
const withoutContraries = (found) => found.filter((f) => {
  const other = isMoney(f.kind) ? undefined : found.find((o) => o.kind === CLAIMS[f.kind].opposite);
  return !other || f.score > other.score || (f.score === other.score && CLAIM_KINDS.indexOf(f.kind) < CLAIM_KINDS.indexOf(other.kind));
});

function read(text, method, model, log) {
  const ready = method === 'rules' ? null : usable(model, method, log);
  if (!ready) return findByRules(text);
  const found = withoutContraries(findByModel(ready, text));
  if (method === 'model') return completeModelClaims(text, found);
  const rules = findByRules(text);
  const said = new Set(rules.claims.flatMap((c) => [c.kind, CLAIMS[c.kind].opposite]));
  const more = completeModelClaims(text, found.filter((f) => !said.has(f.kind)), { used: rules.used });
  return { claims: inOrder([...rules.claims, ...more.claims]), amounts: rules.amounts };
}

export function findClaims(text, { card = null, method = LIVE_CLAIM_METHOD, model = null, log = console.warn } = {}) {
  if (method === 'card') return card ? [cardClaim(card)] : [];
  const { claims, amounts } = read(text, method, model, log);
  if (!card) return claims;
  const same = claims.find((c) => c.kind === card);
  const first = { ...cardClaim(card), ...(same ? { amount: same.amount, who: same.who, words: same.words } : {}) };
  // a money card whose words were not found: the only amount of the text is meant
  if (isMoney(card) && first.amount === null && amounts.length === 1 && !claims.some((c) => c.amount !== null)) [first.amount] = amounts;
  // the person's own card is stronger than the words; only for money both sides can be true (a part was paid)
  const contrary = isMoney(card) ? null : CLAIMS[card].opposite;
  return [first, ...claims.filter((c) => c.kind !== card && c.kind !== contrary)];
}
