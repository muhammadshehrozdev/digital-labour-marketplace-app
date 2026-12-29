// Module 10: the rule for "near the place of work" that the website runs (services/visits/place.js). It stands alone in this file,
// because it is chosen by evaluation/check-in/evaluate.js on development seeds and fixed before the test run, never by hand.
//   { method: 'fixed', R } | { method: 'margin', R, k } | { method: 'probability', R, lo, hi }     R in metres
// margin, in one sentence: near only when the whole circle of doubt is inside 200 m, far only when all of it is outside, otherwise "cannot tell".
export const PLACE_RULE = Object.freeze({ method: 'margin', R: 200, k: 1 });
