// The numbers of the check-in evaluation.
export const DEV_SEEDS = Object.freeze({ first: 20261231, count: 10 });
export const TEST_SEEDS = Object.freeze({ first: 20310101, count: 30 }); // used once
export const seedList = ({ first, count }) => Array.from({ length: count }, (_, i) => first + i);

// Set it before a test run, { date, files }: the SHA-256 of the files in evaluate.js, fingerprint(). The test run refuses without it, and when
// one of the files is different.
export const FROZEN = null;

export const ARRIVALS = 2000; // per seed, world and group
export const GUESSERS = 1000000; // workers who guess five different codes

const RADIUS = { outside: { median: 15, sigma: 0.4 }, inside: { median: 40, sigma: 0.5 }, network: { median: 900, sigma: 0.5 } };
export const PHONES = Object.freeze({
  RADIUS,
  networkOnly: { outside: 0.02, inside: 0.08 }, // the share of readings that only the mobile network answers
  savedRadiusMax: 1000, // a customer's reading over this is refused by the page and drawn again
  home: { lat: 33.6844, lon: 73.0479 }, // Islamabad; only distances matter
});

export const WORLDS = Object.freeze({
  outside: { inside: 0, scale: 1, wild: false },
  mixed: { inside: 0.6, scale: 1, wild: false }, // the main world
  inside: { inside: 1, scale: 1, wild: false },
  too_sure: { inside: 0.6, scale: 1.5, wild: false },
  wild: { inside: 0.6, scale: 1, wild: true },
  worst: { inside: 1, scale: 2, wild: true },
});
export const MAIN_WORLD = 'mixed';

// metres between the worker and the point where the customer saved the place
export const DISTANCES = Object.freeze({ honest: [0, 40], next_street: [200, 400], elsewhere: [300, 10000] });
export const WRONG_PLACES = 0.05; // the share of customers in the group `wrong_place` who saved a place 300 m to 10 km away
export const GROUPS = Object.freeze(['honest', 'next_street', 'elsewhere', 'wrong_place']);

const RADII = [100, 150, 200];
export const CANDIDATES = Object.freeze([
  ...RADII.map((R) => ({ method: 'fixed', R })),
  ...RADII.flatMap((R) => [0.7, 1, 1.5].map((k) => ({ method: 'margin', R, k }))),
  ...RADII.flatMap((R) => [0.001, 0.01].flatMap((lo) => [0.8, 0.9].map((hi) => ({ method: 'probability', R, lo, hi })))),
]);
export const idOf = ({ method, R, k, lo, hi }) => [method, R, k, lo, hi].filter((x) => x !== undefined).join('|');

// the choice on the development seeds, and the hypotheses
export const RULES = Object.freeze({ WRONG_FAR_MAX: 0.005, WRONG_NEAR_MAX: 0.005, AS_GOOD: 0.02, H1_SHARE: 0.5, H2_MAX: 0.001, H3_MIN: 0.8, H4_MAX: 0.001 });
