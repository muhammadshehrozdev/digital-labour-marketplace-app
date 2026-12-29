// Is this phone near the place of work? (Module 10) PURE: no clock, no random numbers, no database.
//
// Every phone gives a radius with its place: with 95% confidence the real place is inside it (W3C Geolocation, `accuracy`). The answer uses
// both radii, of the phone that saved the place and of the phone at the arrival, and may be 'unclear': the phone cannot tell.
// A phone can be made to report a false place, so 'near' never confirms an arrival. It is a hint for an admin.
// The rule was chosen by evaluation/check-in/evaluate.js; the three methods are compared there.
import { PLACE_RULE } from '../../config/placeRule.js';

const EARTH = 6371008.8; // mean radius in metres
const RADIANS = Math.PI / 180;
const SD_PER_RADIUS = 1 / 2.4477; // sqrt(-2 ln 0.05): 95% of errors that are normal in two directions are inside this many standard deviations

// Great-circle distance in metres (haversine).
export function distanceMeters(a, b) {
  const half = (x) => Math.sin((x * RADIANS) / 2) ** 2;
  const h = half(b.lat - a.lat) + Math.cos(a.lat * RADIANS) * Math.cos(b.lat * RADIANS) * half(b.lon - a.lon);
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

// The normal distribution function, from the error function of Abramowitz and Stegun, formula 7.1.26 (error below 1.5e-7).
function phi(x) {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const tail = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-z * z);
  return x >= 0 ? 1 - tail / 2 : tail / 2;
}

const STEPS = 400;
// The chance that the real distance is at most R, when d was measured and the error is normal in both directions with standard deviation s:
// the integral over the circle (Simpson's rule across the line between the two places, the exact formula along it).
export function insideProbability(d, s, R) {
  if (s <= 0) return d <= R ? 1 : 0;
  const m = Math.min(R, 8 * s);
  const step = (2 * m) / STEPS;
  let sum = 0;
  for (let i = 0; i <= STEPS; i += 1) {
    const y = -m + i * step;
    const w = Math.sqrt(Math.max(0, R * R - y * y));
    const across = Math.exp(-((y / s) ** 2) / 2) / (s * Math.sqrt(2 * Math.PI));
    const weight = i === 0 || i === STEPS ? 1 : i % 2 === 1 ? 4 : 2;
    sum += weight * across * (phi((w - d) / s) - phi((-w - d) / s));
  }
  return Math.min(1, Math.max(0, (sum * step) / 3));
}

// The three methods; d = distance, r = both radii together.
const METHODS = {
  fixed: (d, r, { R }) => (d <= R ? 'near' : 'far'),
  margin: (d, r, { R, k }) => (d + k * r <= R ? 'near' : d - k * r > R ? 'far' : 'unclear'),
  probability: (d, r, { R, lo, hi }) => byProbability(insideProbability(d, r * SD_PER_RADIUS, R), { lo, hi }),
};
export const byProbability = (p, { lo, hi }) => (p >= hi ? 'near' : p <= lo ? 'far' : 'unclear');
export const standardDeviation = (r) => r * SD_PER_RADIUS;
export const bothRadii = (a, b) => Math.hypot(a, b);

const isPlace = (p) => [p?.lat, p?.lon, p?.radius].every(Number.isFinite) && p.radius >= 0;

// saved, reading: { lat, lon, radius } -> 'near' | 'far' | 'unclear'. Something that is not a place says nothing about a person.
export function placeResult(saved, reading, rule = PLACE_RULE) {
  const method = METHODS[rule?.method];
  if (!method) throw new Error('unknown method of the place rule');
  if (!isPlace(saved) || !isPlace(reading)) return 'unclear';
  return method(distanceMeters(saved, reading), bothRadii(saved.radius, reading.radius), rule);
}
