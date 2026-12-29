// Module 7: explainable matching, "Best match". PURE: data and small lookups.
//
// PROVISIONAL: the hand-set weights, the nearby cities and the new-worker place are DESIGN PARAMETERS, not facts.
// They were fixed before the evaluation ran; never tune them on its test seeds.
import { canonicalCity } from './regions.js';
import TRAINED_MODEL from './matchModel.generated.js';

// The nine factors, in the order they are shown. Each one is a value between 0 and 1 (services/matching/factors.js).
export const MATCH_FACTORS = Object.freeze(['skill', 'evidence', 'history', 'experience', 'reputation', 'reliability', 'location', 'availability', 'identity']);

// "match-formula-1": set by hand, before any run. The weights add up to 1.
export const FORMULA_WEIGHTS = Object.freeze({
  skill: 0.3, evidence: 0.12, history: 0.1, experience: 0.06, reputation: 0.14, reliability: 0.08, location: 0.06, availability: 0.1, identity: 0.04,
});

// The two sets of weights. The order is always the same weighted sum; only the weights differ.
//   match-formula-1   the weights above
//   match-logistic-1  the weights of a logistic regression trained on SIMULATED jobs (evaluation/matching/train.js)
export const MATCH_METHODS = Object.freeze({
  'match-formula-1': Object.freeze({ id: 'match-formula-1', kind: 'formula', name: 'Weighted sum, weights set by hand', modelId: null, weights: FORMULA_WEIGHTS }),
  'match-logistic-1': Object.freeze({ id: 'match-logistic-1', kind: 'trained', name: 'Weighted sum, weights learned from simulated jobs', modelId: TRAINED_MODEL.modelId, weights: Object.freeze({ ...TRAINED_MODEL.weights }) }),
});
// Which one customers get. Decided by the rule written before the test run, never by hand.
export const LIVE_MATCH_METHOD = 'match-logistic-1';
export const liveMatchMethod = () => MATCH_METHODS[LIVE_MATCH_METHOD];

export const FACTOR_RULES = Object.freeze({
  STRENGTH: Object.freeze({ none: 0, weak: 1 / 3, moderate: 2 / 3, strong: 1 }), // of the approved proof of one skill
  OTHER_JOBS_SHARE: 0.25, // a finished job in another skill counts a quarter
  HISTORY_HALF: 3, // h / (h + 3): three finished jobs of this kind give 0.5
  FULL_EXPERIENCE_YEARS: 10,
  NEARBY_CITY: 0.5,
  BUSY: 0.5,
  BUSY_URGENT: 0.25,
  BOOKED_THEN: 0.5, // multiplied: an accepted booking at the same time of the job's day
});

// The effect of a factor for one worker, as a share of the sum of the weights.
export const EFFECT_LIMITS = Object.freeze({ A_LOT: 0.06, SOME: 0.01 });

export const REASON_RULES = Object.freeze({
  MAX_REASONS: 3, // after the skill line and the city line
  MAX_GOOD_TO_KNOW: 2,
  MIN_YEARS: 2,
  MIN_STARS: 4,
  MIN_ACCEPTED: 3,
  MIN_FINISHED_SHARE: 0.8,
});

// A suitable new worker moves to this place when none of the first five is new (team decision, a matter of fairness).
export const NEW_WORKER_PLACE = 5;

// Cities at most about 35 km apart in a straight line, without mountain routes. PROVISIONAL.
export const NEARBY_CITY_PAIRS = Object.freeze([
  ['Islamabad', 'Rawalpindi'], ['Islamabad', 'Taxila'], ['Islamabad', 'Wah Cantt'], ['Rawalpindi', 'Taxila'], ['Rawalpindi', 'Wah Cantt'],
  ['Taxila', 'Wah Cantt'], ['Taxila', 'Haripur'], ['Wah Cantt', 'Haripur'], ['Abbottabad', 'Mansehra'], ['Abbottabad', 'Haripur'],
  ['Nowshera', 'Mardan'], ['Jhelum', 'Mirpur'],
].map((pair) => Object.freeze(pair)));

const NEARBY = new Map();
for (const [a, b] of NEARBY_CITY_PAIRS) {
  NEARBY.set(a, [...(NEARBY.get(a) ?? []), b]);
  NEARBY.set(b, [...(NEARBY.get(b) ?? []), a]);
}

// The English names of the cities near a city ("pindi" -> Islamabad, Taxila, Wah Cantt); an unknown city has none.
export const nearbyCitiesOf = (city) => [...(NEARBY.get(canonicalCity(city)) ?? [])];
export const areNearby = (a, b) => (NEARBY.get(canonicalCity(a)) ?? []).includes(canonicalCity(b));
