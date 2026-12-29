// Settings of the Module 7 matching simulation. Every value is an ASSUMPTION fixed before
// any run; none is a measurement of the real marketplace.
export { SIM_NOW, DAY_MS } from '../reputation/config.js'; // the fixed "today" of the Module 4 simulator

const seedRange = (first, count) => Object.freeze({ first, count });
export const DEV_SEEDS = seedRange(20261226, 30);
export const TEST_SEEDS = seedRange(20290101, 30); // used by ONE run only
export const seedList = ({ first, count }) => Array.from({ length: count }, (_, i) => first + i);

// Set before the test run: the id of the trained model (config/matchModel.generated.js).
export const FROZEN = Object.freeze({ modelId: '3bfddb8ce2c1', on: '2026-12-26' });

export const SIM = Object.freeze({
  workers: 150,
  jobs: 60,
  category: 'plumbing_sanitary',
  skills: Object.freeze(['plumb_general', 'plumb_pipe', 'plumb_leak', 'plumb_fixtures', 'plumb_geyser', 'plumb_pump', 'plumb_drain']),
  city: 'Rawalpindi',
  nearbyCity: 'Islamabad',
  experienceShape: 2, experienceScale: 4, experienceMax: 40, // years = Gamma(2) x 4
  qualityBeta: Object.freeze([4, 2]), qualityShare: 0.75, fullExperienceYears: 10, // q = 0.75 Beta(4, 2) + 0.25 min(years, 10) / 10
  reliabilityBeta: Object.freeze([8, 2]),
  trueSkillsMin: 1, trueSkillsMax: 5,
  falseClaim: 0.12,
  otherSkillAbility: 0.35, // the ability in every skill that is not a true skill, as a share of q
  proofTrue: 0.3, proofFalse: 0.03, proofStrong: 0.25,
  exaggerate: 0.3, exaggerateSd: 3, emptyYears: 0.05,
  shareNew: 0.4,
  historyDays: 700, historyBase: 0.4, historyQuality: 0.9, historyScale: 3, // 1 + Geometric(3 (0.4 + 0.9 q))
  falseClaimCompletion: 0.6, cancelEarly: 0.4, cancelLate: 0.35, // otherwise a no-show (0.25)
  reviewShare: 0.7, leniency: 0.1, starNoiseSd: 0.15, reviewerOtherWorkersMean: 1.5, shareAuto: 0.1,
  identityBase: 0.3, identityReliability: 0.4,
  available: 0.7, busy: 0.2, // otherwise Offline (0.1)
  bookedThen: 0.05,
  shareNearby: 0.3,
  jobSkillShares: Object.freeze([0.125, 0.5, 0.25, 0.125]), // 0, 1, 2, 3 skills
  statusChance: Object.freeze({ Available: 0.95, Busy: 0.5, Offline: 0.15 }), bookedChance: 0.3, nearbyChance: 0.9,
});

const world = (description, changes = {}) => Object.freeze({ description, changes: Object.freeze(changes) });
export const WORLDS = Object.freeze({
  base: world('the settings of the protocol'),
  false_claims: world('a skill is claimed falsely with probability 0.35', { falseClaim: 0.35 }),
  young_platform: world('85% of the workers are new', { shareNew: 0.85 }),
  old_platform: world('10% of the workers are new', { shareNew: 0.1 }),
  lenient_stars: world('leniency +0.25', { leniency: 0.25 }),
  fake_reviews: world('30% of the workers with q < 0.65 get five fake 5 star reviews within 30 days', { fake: Object.freeze({ share: 0.3, below: 0.65, reviews: 5, days: 30 }) }),
  little_proof: world('approved proof: true skill 0.05, false claim 0.005', { proofTrue: 0.05, proofFalse: 0.005 }),
  years_say_nothing: world('quality does not depend on the own experience; 80% exaggerate their years', { yearsSayNothing: true, exaggerate: 0.8 }),
  noisy_stars: world('star noise sd 0.4', { starNoiseSd: 0.4 }),
  far_workers: world('60% live in a nearby city, whose factor is 0.6', { shareNearby: 0.6, nearbyChance: 0.6 }),
});

export const TRAINING = Object.freeze({ firstSeed: 20280101, jobs: 20000, l2: 0.001, learningRate: 2, steps: 3000, minWeight: 0.15, stableWithin: 0.01 });

export const MARKET = Object.freeze({
  workers: 60, shareNew: 0.5, jobs: 400, joinEvery: 20, shown: 5, // the customer picks from the first five
  firstJobWithin: 200, // jobs after joining; counted for the workers there at the start or joined in the first half
});

export const RULES = Object.freeze({ MIN_GAIN: 0.01, MIN_WINS: 24, MAX_LOSS_ELSEWHERE: 0.01, H2_MAX_CHANCE_LOSS: 0.02, H3_MAX_NDCG_LOSS: 0.02 });
