// Runs the Module 7 matching simulation.
// Run in .\backend:
//   npm run evaluate:matching                         development seeds (as often as needed)
//   npm run evaluate:matching -- --protocol test      the test seeds, ONCE
//   options: --seeds <n> --worlds <a,b> --no-market   (development runs only)
//
// EVERY NUMBER THIS PRINTS IS A SIMULATION RESULT: how the methods behave IF our assumptions hold. Never a real-world result.
import { execSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { DEV_SEEDS, FROZEN, MARKET, SIM, TEST_SEEDS, TRAINING, WORLDS, seedList } from './config.js';
import { simulateWorld, trueChance } from './simulate.js';
import { buildMethods } from './methods.js';
import { idealDcg, listMetrics } from './metrics.js';
import { runMarket } from './market.js';
import { FORMULA_WEIGHTS } from '../../config/matching.js';
import TRAINED_MODEL from '../../config/matchModel.generated.js';
import { matchCandidate } from '../../services/matching/factors.js';
import { summarize } from '../reputation/metrics.js';

export const RESULTS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'results');
export const TEST_PREFIX = 'SIMULATION-match-test-';
export const METRICS = Object.freeze(['ndcg5', 'ndcg10', 'chance5', 'new5']);
const WEIGHTS = { formula: FORMULA_WEIGHTS, trained: TRAINED_MODEL?.weights ?? null };

// Every method on one seed of one world: the mean over the jobs of each measure.
export function evaluateSeed({ seed, world = {}, methods = buildMethods(WEIGHTS), jobs = SIM.jobs }) {
  const sim = simulateWorld({ seed, world, jobs });
  const names = Object.keys(methods);
  const sums = Object.fromEntries(names.map((n) => [n, Object.fromEntries(METRICS.map((m) => [m, 0]))]));
  for (const { job, query, booked } of sim.jobs) {
    const gains = sim.workers.map((w, i) => trueChance(w, query.skillIds, booked[i], world));
    const candidates = sim.workers.map((w, i) => matchCandidate({ query, worker: w.profile, newWorkerValue: sim.newWorkerValue, dayBookings: booked[i] ? [{ timeSlot: 'any' }] : [] }));
    const gainOf = new Map(candidates.map((c, i) => [c, gains[i]]));
    const ideal = idealDcg(gains);
    for (const name of names) {
      const list = methods[name].order(candidates, job._id).slice(0, 10).map((c) => ({ gain: gainOf.get(c), isNew: c.isNew }));
      const m = listMetrics(list, gains, ideal);
      for (const key of METRICS) sums[name][key] += m[key] / sim.jobs.length;
    }
  }
  return sums;
}

const round6 = (x) => Math.round(x * 1e6) / 1e6;
// runs: one { method: { measure: number } } per seed -> { method: { measure: { n, mean, sd, p2_5, p97_5, perSeed } } }
export function summarizeWorld(runs) {
  return Object.fromEntries(Object.keys(runs[0]).map((method) => [method, Object.fromEntries(Object.keys(runs[0][method]).map((key) => {
    const perSeed = runs.map((r) => round6(r[method][key]));
    return [key, { ...summarize(perSeed), perSeed }];
  }))]));
}

export const marketRuns = (weights = WEIGHTS) => ({
  ...Object.fromEntries(Object.entries(weights).filter(([, w]) => w).flatMap(([name, w]) => [[name, { weights: w, place: false }], [`${name}+place`, { weights: w, place: true }]])),
  track_record: { order: 'track_record' },
  updated: { order: 'updated' },
});

// The test run may start only when the model is frozen, the code is committed, and no test result exists.
export function testRefusal({ frozen = FROZEN, modelId, commit, existing = [] }) {
  if (!frozen) return 'nothing is frozen yet (FROZEN is null in evaluation/matching/config.js).';
  if (frozen.modelId !== modelId) return `the trained model ${modelId} is not the frozen one (${frozen.modelId}).`;
  if (!commit || commit.includes('+uncommitted')) return 'commit first: the test run must name a clean commit.';
  if (existing.length) return `a test result already exists (${existing.join(', ')}). The test run happens ONCE.`;
  return null;
}

// ---- one seed is one task; the tasks run on several threads (each task is independent and deterministic) ----
const runTask = (t) => (t.kind === 'market' ? runMarket({ seed: t.seed, ...marketRuns()[t.name] }) : evaluateSeed({ seed: t.seed, world: WORLDS[t.name].changes }));

function runAll(tasks, threads, onDone) {
  const results = new Array(tasks.length);
  let next = 0;
  return Promise.all(Array.from({ length: Math.min(threads, tasks.length) }, () => new Promise((done, fail) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { matchingPool: true } });
    const give = () => {
      if (next >= tasks.length) { worker.postMessage(null); done(); return; }
      worker.postMessage({ index: next, task: tasks[next] });
      next += 1;
    };
    worker.on('message', ({ index, result }) => { results[index] = result; onDone(); give(); });
    worker.on('error', fail);
    give();
  }))).then(() => results);
}
if (!isMainThread && workerData?.matchingPool) {
  parentPort.on('message', (m) => { if (m === null) process.exit(0); parentPort.postMessage({ index: m.index, result: runTask(m.task) }); });
}

export async function evaluateAll({ seeds, worlds = Object.keys(WORLDS), market = true, threads = Math.max(1, Math.min(4, availableParallelism() - 1)), onProgress = () => {} }) {
  const tasks = [
    ...worlds.flatMap((name) => seeds.map((seed) => ({ kind: 'world', name, seed }))),
    ...(market ? Object.keys(marketRuns()).flatMap((name) => seeds.map((seed) => ({ kind: 'market', name, seed }))) : []),
  ];
  let done = 0;
  const results = await runAll(tasks, threads, () => { done += 1; onProgress(done, tasks.length); });
  const of = (kind, name) => results.filter((_, i) => tasks[i].kind === kind && tasks[i].name === name);
  const labels = buildMethods(WEIGHTS);
  return {
    worlds: Object.fromEntries(worlds.map((name) => [name, { description: WORLDS[name].description, changes: WORLDS[name].changes, methods: summarizeWorld(of('world', name)) }])),
    market: market ? { settings: MARKET, methods: Object.fromEntries(Object.keys(marketRuns()).map((name) => [name, summarizeWorld(of('market', name).map((r) => ({ m: r }))).m])) } : null,
    labels: Object.fromEntries(Object.entries(labels).map(([name, m]) => [name, { label: m.label, kind: m.kind }])),
  };
}

// ---- printing ----
const f3 = (s) => `${s.mean.toFixed(3)} (${(s.sd ?? 0).toFixed(3)})`.padStart(15);
export function printReport(report, log = console.log) {
  log(`SIMULATION RESULTS, ${report.protocol}: seeds ${report.seeds.first}..${report.seeds.last}. Each cell: mean (sd) over the seeds.`);
  for (const [name, world] of Object.entries(report.worlds)) {
    log(`\n[${name}] ${world.description}`);
    log(`${''.padEnd(28)}${METRICS.map((m) => m.padStart(15)).join('')}`);
    for (const [method, m] of Object.entries(world.methods)) if (name === 'base' || report.labels[method].kind !== 'ablation') log(`${method.padEnd(28)}${METRICS.map((k) => f3(m[k])).join('')}`);
  }
  if (!report.market) return;
  const keys = ['meanChance', 'firstJobShare', 'neverShownShare', 'giniExposure'];
  log(`\n[market] ${report.market.settings.jobs} jobs\n${''.padEnd(28)}${keys.map((m) => m.padStart(15)).join('')}`);
  for (const [method, m] of Object.entries(report.market.methods)) log(`${method.padEnd(28)}${keys.map((k) => f3(m[k])).join('')}`);
}

export function gitCommit() {
  try {
    const run = (cmd) => execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return run('git status --porcelain') ? `${run('git rev-parse HEAD')}+uncommitted-changes` : run('git rev-parse HEAD');
  } catch {
    return null;
  }
}

// JSON with one line per list of numbers (the per-seed values)
export const toJson = (report) => `${JSON.stringify(report, null, 1).replace(/\[\s+(-?[\d.eE+-]+(?:,\s+-?[\d.eE+-]+)*)\s+\]/g, (_, xs) => `[${xs.replace(/\s+/g, ' ')}]`)}\n`;

async function main(argv) {
  const value = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
  const protocol = value('--protocol') ?? 'dev';
  if (!['dev', 'test'].includes(protocol)) throw new Error('Use --protocol test, or nothing for the development seeds.');
  const isTest = protocol === 'test';
  if (isTest && ['--seeds', '--worlds', '--no-market'].some((f) => argv.includes(f))) throw new Error('The protocol fixes the seeds, the worlds and the market of the test run.');
  const commit = gitCommit();
  mkdirSync(RESULTS_DIR, { recursive: true });
  if (isTest) {
    const refusal = testRefusal({ modelId: TRAINED_MODEL?.modelId, commit, existing: readdirSync(RESULTS_DIR).filter((f) => f.startsWith(TEST_PREFIX)) });
    if (refusal) throw new Error(`Refused: ${refusal}`);
  }
  const range = isTest ? TEST_SEEDS : { ...DEV_SEEDS, count: Math.min(DEV_SEEDS.count, Number.parseInt(value('--seeds') ?? DEV_SEEDS.count, 10)) };
  const seeds = seedList(range);
  const worlds = value('--worlds')?.split(',') ?? Object.keys(WORLDS);
  const started = new Date();
  const body = await evaluateAll({ seeds, worlds, market: !argv.includes('--no-market') });
  const report = {
    label: 'SIMULATION',
    warning: 'SIMULATION RESULTS: how the methods behave if the simulator assumptions hold. They are not real-world results.',
    protocol: isTest ? 'match-test (pre-registered, one run)' : 'development seeds',
    date: started.toISOString().slice(0, 10), startedAt: started.toISOString(), seconds: Math.round((Date.now() - started) / 1000), gitCommit: commit,
    seeds: { first: seeds[0], last: seeds.at(-1), count: seeds.length },
    simulation: SIM, training: TRAINING, trainedModelId: TRAINED_MODEL?.modelId ?? null, weights: WEIGHTS,
    ...body,
  };
  printReport(report);
  if (isTest) {
    const file = join(RESULTS_DIR, `${TEST_PREFIX}${report.date}-${commit.slice(0, 8)}.json`);
    writeFileSync(file, toJson(report));
    console.log(`\nwritten: ${file.replace(process.cwd(), '.')}`);
  }
  console.log(`${report.seconds} s, git ${commit?.slice(0, 8)}${commit?.includes('+') ? ' + uncommitted changes' : ''}, trained model ${report.trainedModelId ?? 'none'}`);
}

if (isMainThread && process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err) => { console.error(err.message); process.exit(1); });
}
