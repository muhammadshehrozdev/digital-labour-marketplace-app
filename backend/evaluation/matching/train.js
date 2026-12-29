// Trains "match-logistic-1" on SIMULATED past jobs: a logistic regression in plain JavaScript.
// Run in .\backend:   npm run match:train            (writes the two model files)
//                     npm run match:train -- --check (only trains again and compares; writes nothing)
//
// The model learns from the same kind of simulated world it is tested in. A good result shows that the method can
// learn weights, NOT that these weights are right for real customers.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIM, TRAINING } from './config.js';
import { simulateWorld, stream, trueChance } from './simulate.js';
import { MATCH_FACTORS } from '../../config/matching.js';
import { matchCandidate } from '../../services/matching/factors.js';

const HERE = dirname(fileURLToPath(import.meta.url));
export const MODEL_JSON = join(HERE, 'models', 'match-logistic-1.json');
export const MODEL_JS = resolve(HERE, '../../config/matchModel.generated.js');
const round6 = (x) => Math.round(x * 1e6) / 1e6;

// One row per past job: the nine values of a RANDOM worker who offers at least one needed skill (no needed skill: any
// worker), and whether it became a good job (y = 1 with the true chance).
export function pastJobs({ firstSeed, jobs }) {
  const rows = [];
  for (let seed = firstSeed; rows.length < jobs; seed += 1) {
    const sim = simulateWorld({ seed });
    const rng = stream(seed, 'training');
    for (const { query, booked } of sim.jobs.slice(0, jobs - rows.length)) {
      const able = sim.workers.map((_, i) => i).filter((i) => query.skillIds.length === 0 || sim.workers[i].profile.skills.some((s) => query.skillIds.includes(s.skillId)));
      const i = rng.pick(able);
      const { values } = matchCandidate({ query, worker: sim.workers[i].profile, newWorkerValue: sim.newWorkerValue, dayBookings: booked[i] ? [{ timeSlot: 'any' }] : [] });
      rows.push({ seed, x: MATCH_FACTORS.map((k) => values[k]), y: rng.next() < trueChance(sim.workers[i], query.skillIds, booked[i]) ? 1 : 0 });
    }
  }
  return rows;
}

// Full-batch gradient descent from zero on: mean log loss + (l2 / 2) * sum of w^2 (not on the intercept). After every
// step a weight below minWeight is set to minWeight (projected gradient): a design rule, not a finding.
export function trainLogistic(rows, { l2, learningRate, steps, minWeight }) {
  const n = rows.length;
  const d = rows[0].x.length;
  const x = Float64Array.from(rows.flatMap((r) => r.x));
  const y = Float64Array.from(rows, (r) => r.y);
  const w = new Float64Array(d);
  let b = 0;
  const g = new Float64Array(d);
  for (let step = 0; step < steps; step += 1) {
    g.fill(0);
    let gb = 0;
    for (let i = 0, at = 0; i < n; i += 1, at += d) {
      let z = b;
      for (let k = 0; k < d; k += 1) z += w[k] * x[at + k];
      const error = 1 / (1 + Math.exp(-z)) - y[i];
      gb += error;
      for (let k = 0; k < d; k += 1) g[k] += error * x[at + k];
    }
    for (let k = 0; k < d; k += 1) w[k] = Math.max(minWeight, w[k] - learningRate * (g[k] / n + l2 * w[k]));
    b -= learningRate * (gb / n);
  }
  return { weights: [...w], intercept: b };
}

export const modelIdOf = (weights) => createHash('sha256').update(JSON.stringify(MATCH_FACTORS.map((k) => [k, weights[k]]))).digest('hex').slice(0, 12);

export function trainModel(settings = TRAINING, rows = pastJobs(settings)) {
  const { weights: raw, intercept } = trainLogistic(rows, settings);
  const weights = Object.fromEntries(MATCH_FACTORS.map((k, i) => [k, round6(raw[i])]));
  return {
    method: 'match-logistic-1',
    modelId: modelIdOf(weights),
    label: 'Trained on SIMULATED jobs only. The weights say nothing about real customers.',
    weights,
    intercept: round6(intercept),
    training: { ...settings, lastSeed: rows.at(-1).seed, world: 'base', jobsPerSeed: SIM.jobs, goodJobs: rows.reduce((s, r) => s + r.y, 0) },
  };
}

export const moduleText = (model) => `// Written by npm run match:train (Module 7; evaluation/matching/train.js). Do not edit: the modelId would no longer match.
// A logistic regression trained on SIMULATED jobs only. Imported statically, so it is always deployed.
export default Object.freeze(${JSON.stringify(model, null, 2)});
`;

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rows = pastJobs(TRAINING);
  const model = trainModel(TRAINING, rows);
  // the check of the protocol: twice as many steps change no weight by more than 0.01
  const longer = trainLogistic(rows, { ...TRAINING, steps: 2 * TRAINING.steps }).weights;
  const change = Math.max(...MATCH_FACTORS.map((k, i) => Math.abs(longer[i] - model.weights[k])));
  console.log(`SIMULATED training data: ${rows.length} jobs, seeds ${TRAINING.firstSeed}..${model.training.lastSeed}, ${model.training.goodJobs} good jobs`);
  for (const k of MATCH_FACTORS) console.log(`  ${k.padEnd(14)}${model.weights[k].toFixed(6)}${model.weights[k] <= TRAINING.minWeight ? '  (at the floor)' : ''}`);
  console.log(`  ${'intercept'.padEnd(14)}${model.intercept.toFixed(6)}  (not used in the order)`);
  console.log(`${2 * TRAINING.steps} steps instead of ${TRAINING.steps} change a weight by at most ${change.toFixed(6)} -> ${change <= TRAINING.stableWithin ? 'stable' : 'NOT STABLE: raise the steps before the freeze'}`);
  console.log(`model id ${model.modelId}`);
  if (change > TRAINING.stableWithin) process.exit(1);
  if (!process.argv.includes('--check')) {
    writeFileSync(MODEL_JSON, `${JSON.stringify(model, null, 2)}\n`);
    writeFileSync(MODEL_JS, moduleText(model));
    console.log('written: evaluation/matching/models/match-logistic-1.json and config/matchModel.generated.js');
  }
}
