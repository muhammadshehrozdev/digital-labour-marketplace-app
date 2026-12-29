// The choice of the rule (development seeds) and the four hypotheses. PURE.
import { MAIN_WORLD, RULES, WORLDS, idOf } from './config.js';

// cells: { [idOf(rule)]: { [world]: { [group]: { near: { mean }, far: { mean }, unclear: { mean } } } } }
const share = (cells, rule, world, group, answer) => cells[idOf(rule)][world][group][answer].mean;

// -> { rule, passed: [ids], none } from margin and probability
export function choose(cells, candidates) {
  const allowed = candidates.filter((c) => c.method !== 'fixed');
  const honest = (c, answer) => share(cells, c, MAIN_WORLD, 'honest', answer);
  const passed = allowed.filter((c) => honest(c, 'far') <= RULES.WRONG_FAR_MAX && share(cells, c, MAIN_WORLD, 'next_street', 'near') <= RULES.WRONG_NEAR_MAX);
  if (passed.length === 0) return { rule: allowed.reduce((a, b) => (honest(b, 'far') < honest(a, 'far') ? b : a)), passed: [], none: true };
  const best = Math.max(...passed.map((c) => honest(c, 'near')));
  const order = (c) => [c.method === 'margin' ? 0 : 1, c.R, -honest(c, 'near')];
  const before = (a, b) => { const [x, y] = [order(a), order(b)]; const i = x.findIndex((v, j) => v !== y[j]); return i < 0 ? 0 : x[i] - y[i]; };
  const rule = passed.filter((c) => honest(c, 'near') >= best - RULES.AS_GOOD).sort(before)[0];
  return { rule, passed: passed.map(idOf), none: false };
}

const percent = (x) => `${(100 * x).toFixed(2)}%`;
export function decide({ cells, rule, guess }) {
  const fixed = { method: 'fixed', R: rule.R };
  const h1 = Object.keys(WORLDS).map((world) => ({ world, ours: share(cells, rule, world, 'honest', 'far'), usual: share(cells, fixed, world, 'honest', 'far') }));
  const failed1 = h1.filter((x) => x.ours > RULES.H1_SHARE * x.usual);
  const elsewhere = share(cells, rule, MAIN_WORLD, 'elsewhere', 'near');
  const honest = share(cells, rule, MAIN_WORLD, 'honest', 'near');
  const guessed = guess.inside / guess.workers;
  const line = (id, text, met, value) => ({ id, text, met, value });
  return [
    line('H1', 'in every world honest workers are wrongly called far at most half as often as with the fixed rule of the same R', failed1.length === 0, h1.map((x) => `${x.world}: ${percent(x.ours)} instead of ${percent(x.usual)}`).join('; ')),
    line('H2', 'in the world mixed at most 0.1% of the arrivals from elsewhere are called near', elsewhere <= RULES.H2_MAX, percent(elsewhere)),
    line('H3', 'in the world mixed at least 80% of the honest arrivals are called near', honest >= RULES.H3_MIN, percent(honest)),
    line('H4', 'at most 0.1% of the workers who guess five different codes get in', guessed <= RULES.H4_MAX, `${guess.inside} of ${guess.workers} (${(100 * guessed).toFixed(3)}%)`),
  ];
}
