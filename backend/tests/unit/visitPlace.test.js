// Module 10: near, far or cannot tell (services/visits/place.js) and the code at the door (services/visits/code.js). Pure functions.
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { distanceMeters, insideProbability, placeResult } from '../../services/visits/place.js';
import { CODE_TRIES, newCode, sameCode } from '../../services/visits/code.js';
import { createRng } from '../../evaluation/reputation/rng.js';

const HOME = { lat: 33.6844, lon: 73.0479 };
// a place `meters` north of HOME (one degree of latitude = 111,195 m on this sphere)
const north = (meters, radius) => ({ lat: HOME.lat + meters / 111195.08, lon: HOME.lon, radius });

describe('distance in metres', () => {
  test('the check values of the protocol', () => {
    expect(distanceMeters(HOME, { lat: 33.6844, lon: 73.0489 })).toBeCloseTo(92.5, 1);
    expect(distanceMeters(HOME, { lat: 33.6854, lon: 73.0479 })).toBeCloseTo(111.2, 1);
    expect(Math.round(distanceMeters(HOME, { lat: 33.5651, lon: 73.0169 }))).toBe(13573);
  });
  test('zero at the same place, the same in both directions, half the earth at most', () => {
    expect(distanceMeters(HOME, HOME)).toBe(0);
    const other = { lat: 24.8607, lon: 67.0011 };
    expect(distanceMeters(HOME, other)).toBeCloseTo(distanceMeters(other, HOME), 6);
    expect(distanceMeters({ lat: 0, lon: 0 }, { lat: 0, lon: 180 })).toBeCloseTo(Math.PI * 6371008.8, 3);
  });
});

describe('the chance that the real distance is inside the circle', () => {
  test.each([
    [100, 20, 150, 0.9922], [150, 20, 150, 0.4733], [150, 1, 150, 0.4987], [140, 5, 150, 0.9763],
    [200, 20, 150, 0.0053], [500, 150, 200, 0.0125], [0, 400, 200, 0.1175], [900, 10, 200, 0],
  ])('d %d, s %d, R %d -> %d (another program)', (d, s, R, wanted) => {
    expect(Math.abs(insideProbability(d, s, R) - wanted)).toBeLessThan(0.0001);
  });
  test('in the middle of the circle it is the known formula 1 - exp(-R^2 / 2s^2)', () => {
    for (const [s, R] of [[30, 100], [100, 150], [250, 200]]) expect(Math.abs(insideProbability(0, s, R) - (1 - Math.exp(-(R ** 2) / (2 * s ** 2))))).toBeLessThan(0.0001);
  });
  test('a phone without any error: a yes or a no', () => {
    expect([insideProbability(149, 0, 150), insideProbability(150, 0, 150), insideProbability(151, 0, 150)]).toEqual([1, 1, 0]);
  });
  test('it falls with the distance and stays between 0 and 1', () => {
    let last = 1;
    for (let d = 0; d <= 1200; d += 40) {
      const p = insideProbability(d, 60, 200);
      expect(p).toBeLessThanOrEqual(last + 1e-9);
      expect(p).toBeGreaterThanOrEqual(0);
      last = p;
    }
  });
});

describe('near, far or cannot tell', () => {
  const saved = { ...HOME, radius: 30 };
  test('fixed: only the distance counts', () => {
    const rule = { method: 'fixed', R: 150 };
    expect(placeResult(saved, north(149, 5000), rule)).toBe('near');
    expect(placeResult(saved, north(151, 5000), rule)).toBe('far');
  });
  test('margin: the borders, with r = sqrt(r1^2 + r2^2)', () => {
    const rule = { method: 'margin', R: 200, k: 1 }; // r = sqrt(30^2 + 40^2) = 50
    expect(placeResult(saved, north(149.9, 40), rule)).toBe('near');
    expect(placeResult(saved, north(150.1, 40), rule)).toBe('unclear');
    expect(placeResult(saved, north(249.9, 40), rule)).toBe('unclear');
    expect(placeResult(saved, north(250.1, 40), rule)).toBe('far');
    expect(placeResult(saved, north(0, 5000), rule)).toBe('unclear'); // a phone that knows nothing says nothing
  });
  test('probability: hi and lo', () => {
    const rule = { method: 'probability', R: 150, lo: 0.001, hi: 0.9 };
    expect(placeResult(saved, north(60, 40), rule)).toBe('near');
    expect(placeResult(saved, north(150, 40), rule)).toBe('unclear');
    expect(placeResult(saved, north(300, 40), rule)).toBe('far');
  });
  test('something that is not a place says nothing, never an error and never "far"', () => {
    const rule = { method: 'margin', R: 200, k: 1 };
    for (const bad of [null, undefined, {}, { lat: 'x', lon: 73, radius: 5 }, { lat: 33, lon: 73, radius: -1 }, { lat: 33, lon: 73, radius: Number.NaN }]) {
      expect(placeResult(saved, bad, rule)).toBe('unclear');
      expect(placeResult(bad, north(0, 10), rule)).toBe('unclear');
    }
  });
  test('an unknown method is a mistake of ours and is not hidden', () => {
    expect(() => placeResult(saved, north(0, 5), { method: 'magic', R: 1 })).toThrow(/method/);
  });
});

describe('the code of the customer', () => {
  test('four digits, also with zeros in front', () => {
    expect(newCode(() => 382)).toBe('0382');
    expect(newCode(() => 0)).toBe('0000');
    const asked = [];
    newCode((from, to) => { asked.push(from, to); return 9999; });
    expect(asked).toEqual([0, 10000]); // the upper border is not included, as in crypto.randomInt
    const rng = createRng(777010);
    for (let i = 0; i < 500; i += 1) expect(newCode((a, b) => rng.int(a, b - 1))).toMatch(/^\d{4}$/);
  });
  test('the same code: exactly four digits, nothing else', () => {
    expect(sameCode('0382', '0382')).toBe(true);
    for (const wrong of ['0383', '382', '00382', ' 0382', '', null, undefined, 382, ['0382'], { length: 4 }]) expect(sameCode(wrong, '0382'), String(wrong)).toBe(false);
    for (const nothing of [null, undefined, '', '12']) expect(sameCode(nothing, nothing)).toBe(false); // no code was made: nothing fits
  });
  test('five tries', () => expect(CODE_TRIES).toBe(5));
});

test('the pure files use no clock, no random number, no database and no package', () => {
  for (const f of ['place.js', 'code.js']) {
    const text = readFileSync(resolve(import.meta.dirname, '../../services/visits', f), 'utf8');
    expect(text).not.toMatch(/Math\.random|Date\.now|new Date|mongoose|console\./);
    expect([...text.matchAll(/from '([^']+)'/g)].map((m) => m[1]).filter((m) => !m.startsWith('node:') && m !== '../../config/placeRule.js')).toEqual([]);
  }
});
