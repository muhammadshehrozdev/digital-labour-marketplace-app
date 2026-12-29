// The made-up phones and arrivals of the check-in simulation. Seeded; no Math.random and no clock.
import { newCode, sameCode, CODE_TRIES } from '../../services/visits/code.js';
import { createRng } from '../reputation/rng.js';
import { DISTANCES, PHONES, WORLDS, WRONG_PLACES } from './config.js';

const SD_PER_RADIUS = 1 / Math.sqrt(-2 * Math.log(0.05));
const METRES_PER_DEGREE = (6371008.8 * Math.PI) / 180;
const { home } = PHONES;
// a point `east` and `north` metres away from home, in degrees
const toPlace = (east, north) => {
  const lat = home.lat + north / METRES_PER_DEGREE;
  return { lat, lon: home.lon + east / (METRES_PER_DEGREE * Math.cos((lat * Math.PI) / 180)) };
};
const five = (x) => Math.round(x * 1e5) / 1e5;

const logNormal = (rng, { median, sigma }) => median * Math.exp(sigma * rng.normal());
const reportedRadius = (rng, inside) => {
  const where = inside ? 'inside' : 'outside';
  return logNormal(rng, PHONES.RADIUS[rng.next() < PHONES.networkOnly[where] ? 'network' : where]);
};

// What a phone says when it is really at (east, north): a place with an error, and its radius.
export function phoneReading(rng, world, { east, north }, { maxRadius = Infinity } = {}) {
  let radius;
  do radius = reportedRadius(rng, rng.next() < world.inside); while (radius > maxRadius);
  const wild = world.wild ? 1 / Math.sqrt((2 * rng.gamma(1.5)) / 3) : 1; // chi-square with 3 degrees of freedom = 2 x Gamma(1.5)
  const sd = radius * SD_PER_RADIUS * world.scale * wild;
  return { ...toPlace(east + sd * rng.normal(), north + sd * rng.normal()), radius };
}

const uniform = (rng, [from, to]) => from + rng.next() * (to - from);
const logUniform = (rng, [from, to]) => from * (to / from) ** rng.next();
// The real distance between the worker and the point where the customer saved the place.
function realDistance(rng, group) {
  if (group === 'elsewhere' || (group === 'wrong_place' && rng.next() < WRONG_PLACES)) return logUniform(rng, DISTANCES.elsewhere);
  return uniform(rng, DISTANCES[group === 'next_street' ? 'next_street' : 'honest']);
}

// One arrival: { saved, reading }, as the website gets them (the saved place has five decimals).
export function arrival(rng, worldName, group) {
  const world = WORLDS[worldName];
  const distance = realDistance(rng, group);
  const angle = 2 * Math.PI * rng.next();
  const saved = phoneReading(rng, world, { east: 0, north: 0 }, { maxRadius: PHONES.savedRadiusMax });
  const reading = phoneReading(rng, world, { east: distance * Math.cos(angle), north: distance * Math.sin(angle) });
  return { saved: { ...saved, lat: five(saved.lat), lon: five(saved.lon) }, reading };
}

// How many of `workers` get in when each guesses five different codes and the website runs its real functions.
export function guessers(seed, workers) {
  const rng = createRng(seed ^ 0x0c0de);
  const randomInt = (from, to) => from + Math.floor(rng.next() * (to - from));
  let inside = 0;
  for (let i = 0; i < workers; i += 1) {
    const code = newCode(randomInt);
    const guesses = new Set();
    while (guesses.size < CODE_TRIES) guesses.add(newCode(randomInt));
    for (const guess of guesses) if (sameCode(guess, code)) { inside += 1; break; }
  }
  return inside;
}
