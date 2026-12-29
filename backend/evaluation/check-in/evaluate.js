// Runs the check-in simulation.
// Run in .\backend:
//   npm run evaluate:check-in                         development seeds and the choice of the rule (as often as needed)
//   npm run evaluate:check-in -- --protocol test      the test seeds, ONCE
//   option: --seeds <n>                               (development runs only)
//
// EVERY NUMBER THIS PRINTS IS A SIMULATION RESULT: made-up phones with errors that we assumed. Never a real-world result.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { PLACE_RULE } from '../../config/placeRule.js';
import { bothRadii, byProbability, distanceMeters, insideProbability, placeResult, standardDeviation } from '../../services/visits/place.js';
import { gitCommit, toJson } from '../matching/evaluate.js';
import { createRng } from '../reputation/rng.js';
import { ARRIVALS, CANDIDATES, DEV_SEEDS, FROZEN, GROUPS, GUESSERS, MAIN_WORLD, PHONES, RULES, TEST_SEEDS, WORLDS, idOf, seedList } from './config.js';
import { choose, decide } from './decide.js';
import { arrival, guessers } from './simulate.js';

const HERE = dirname(fileURLToPath(import.meta.url));
export const RESULTS_DIR = join(HERE, 'results');
export const TEST_PREFIX = 'SIMULATION-checkin-test-';
export const DEV_FILE = 'SIMULATION-checkin-development.json';
export const ANSWERS = ['near', 'far', 'unclear'];

// ---- one seed: every candidate looks at the same arrivals ----
// The chance of the probability rule is the slow part and is the same for every lo and hi: it is computed once per R. A unit test compares
// these answers with placeResult(), the function of the website.
export function answersFor({ saved, reading }) {
  const d = distanceMeters(saved, reading);
  const s = standardDeviation(bothRadii(saved.radius, reading.radius));
  const chance = new Map();
  return CANDIDATES.map((rule) => {
    if (rule.method !== 'probability') return placeResult(saved, reading, rule);
    if (!chance.has(rule.R)) chance.set(rule.R, insideProbability(d, s, rule.R));
    return byProbability(chance.get(rule.R), rule);
  });
}

export function evaluateSeed(seed, { arrivals = ARRIVALS } = {}) {
  const rng = createRng(seed);
  return Object.fromEntries(Object.keys(WORLDS).map((world) => [world, Object.fromEntries(GROUPS.map((group) => {
    const counts = CANDIDATES.map(() => ({ near: 0, far: 0, unclear: 0 }));
    for (let i = 0; i < arrivals; i += 1) answersFor(arrival(rng, world, group)).forEach((answer, c) => { counts[c][answer] += 1; });
    return [group, counts.map((n) => ANSWERS.map((a) => n[a] / arrivals))];
  }))]));
}

// ---- all seeds together ----
const round = (x) => Math.round(x * 1e6) / 1e6;
export function quantile(values, q) {
  const xs = [...values].sort((a, b) => a - b);
  const at = (xs.length - 1) * q;
  const i = Math.floor(at);
  return xs[i] + (at - i) * ((xs[i + 1] ?? xs[i]) - xs[i]);
}
const summary = (xs) => ({ mean: round(xs.reduce((s, x) => s + x, 0) / xs.length), low: round(quantile(xs, 0.025)), high: round(quantile(xs, 0.975)) });
export const combine = (runs) => Object.fromEntries(CANDIDATES.map((rule, c) => [idOf(rule), Object.fromEntries(Object.keys(WORLDS).map((world) => [world, Object.fromEntries(GROUPS.map((group) => [group,
  Object.fromEntries(ANSWERS.map((a, i) => [a, summary(runs.map((r) => r[world][group][c][i]))]))]))]))]));

// ---- one seed is one task; the seeds run on several threads and are put together in their own order ----
function runAll(seeds, onDone, threads = Math.max(1, Math.min(4, availableParallelism()))) {
  const results = new Array(seeds.length);
  let next = 0;
  return Promise.all(Array.from({ length: Math.min(threads, seeds.length) }, () => new Promise((done, fail) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { checkInPool: true } });
    const give = () => {
      if (next >= seeds.length) { worker.postMessage(null); done(); return; }
      worker.postMessage({ index: next, seed: seeds[next] });
      next += 1;
    };
    worker.on('message', ({ index, result }) => { results[index] = result; onDone(seeds[index]); give(); });
    worker.on('error', fail);
    give();
  }))).then(() => results);
}
if (!isMainThread && workerData?.checkInPool) {
  parentPort.on('message', (m) => { if (m === null) process.exit(0); parentPort.postMessage({ index: m.index, result: evaluateSeed(m.seed) }); });
}

// ---- the freeze ----
const FILES = ['../../config/placeRule.js', '../../services/visits/place.js', '../../services/visits/code.js', 'config.js', 'simulate.js', 'decide.js', 'evaluate.js'];
const frozenText = (text) => text.replaceAll('\r\n', '\n').replace(/export const FROZEN = [^;]*;/, ''); // config.js without the freeze itself
export const fingerprint = () => Object.fromEntries(FILES.map((f) => [f.replace('../../', ''), createHash('sha256').update(frozenText(readFileSync(join(HERE, f), 'utf8'))).digest('hex')]));

export function testRefusal({ frozen = FROZEN, files, commit, existing = [] }) {
  if (!frozen) return 'nothing is frozen yet (FROZEN is null in evaluation/check-in/config.js).';
  const different = Object.keys(files).filter((f) => frozen.files[f] !== files[f]);
  if (different.length) return `these files changed after the freeze: ${different.join(', ')}.`;
  if (!commit || commit.includes('+uncommitted')) return 'commit first: the test run must name a clean commit.';
  if (existing.length) return `a test result already exists (${existing.join(', ')}). The test run happens ONCE.`;
  return null;
}

// ---- printing ----
const pct = (x) => `${(100 * x).toFixed(2)}%`;
export function printReport(report, log = console.log) {
  log(`SIMULATION RESULTS, ${report.protocol}: seeds ${report.seeds.first}..${report.seeds.last}, ${report.arrivals} arrivals per seed, world and group.`);
  log(`\nworld ${MAIN_WORLD}\n${'rule'.padEnd(26)}${['honest near', 'wrongly far', 'cannot tell', 'next st. near', 'elsewh. near'].map((h) => h.padStart(15)).join('')}`);
  for (const [id, worlds] of Object.entries(report.cells)) {
    const w = worlds[MAIN_WORLD];
    log(`${id.padEnd(26)}${[w.honest.near, w.honest.far, w.honest.unclear, w.next_street.near, w.elsewhere.near].map((c) => pct(c.mean).padStart(15)).join('')}${report.choice?.passed.includes(id) ? '  passes' : ''}`);
  }
  if (report.choice) log(`\nchosen by the rule of the protocol: ${idOf(report.choice.rule)}${report.choice.none ? ' (NONE PASSED)' : ''}`);
  const id = idOf(report.rule);
  log(`\n${id} in every world\n${'world'.padEnd(12)}${['honest near', 'wrongly far', 'fixed: far', 'cannot tell', 'elsewh. near'].map((h) => h.padStart(15)).join('')}`);
  for (const world of Object.keys(WORLDS)) {
    const w = report.cells[id][world];
    log(`${world.padEnd(12)}${[w.honest.near, w.honest.far, report.cells[idOf({ method: 'fixed', R: report.rule.R })][world].honest.far, w.honest.unclear, w.elsewhere.near].map((c) => pct(c.mean).padStart(15)).join('')}`);
  }
  for (const h of report.hypotheses) log(`${h.id} ${h.met ? 'met' : 'NOT MET'}: ${h.text}: ${h.value}`);
}

async function main(argv) {
  const value = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
  const protocol = value('--protocol') ?? 'dev';
  if (!['dev', 'test'].includes(protocol)) throw new Error('Use --protocol test, or nothing for the development seeds.');
  const isTest = protocol === 'test';
  if (isTest && argv.includes('--seeds')) throw new Error('The protocol fixes the seeds of the test run.');
  const commit = gitCommit();
  mkdirSync(RESULTS_DIR, { recursive: true });
  if (isTest) {
    const refusal = testRefusal({ files: fingerprint(), commit, existing: readdirSync(RESULTS_DIR).filter((f) => f.startsWith(TEST_PREFIX)) });
    if (refusal) throw new Error(`Refused: ${refusal}`);
  }
  const count = Math.min(DEV_SEEDS.count, Number.parseInt(value('--seeds') ?? DEV_SEEDS.count, 10));
  const seeds = seedList(isTest ? TEST_SEEDS : { ...DEV_SEEDS, count });
  const started = new Date();
  const cells = combine(await runAll(seeds, (seed) => console.error(`seed ${seed} done`)));
  const choice = isTest ? null : choose(cells, CANDIDATES);
  const rule = isTest ? PLACE_RULE : choice.rule; // the test run measures the frozen rule and chooses nothing
  const guess = { workers: GUESSERS, inside: guessers(seeds[0], GUESSERS) };
  const report = {
    label: 'SIMULATION',
    warning: 'SIMULATION RESULTS: made-up phones with errors that we assumed. They show how the rules behave if phones behave like this; they are not real-world results.',
    protocol: isTest ? 'checkin-test (pre-registered, one run)' : 'development seeds (used to choose the rule, not a result)',
    date: started.toISOString().slice(0, 10), startedAt: started.toISOString(), seconds: Math.round((Date.now() - started) / 1000), gitCommit: commit,
    seeds: { first: seeds[0], last: seeds.at(-1), count: seeds.length }, arrivals: ARRIVALS, phones: PHONES, worlds: WORLDS, limits: RULES, files: fingerprint(),
    ...(choice ? { choice } : {}), rule, cells, guess, hypotheses: decide({ cells, rule, guess }),
  };
  printReport(report);
  if (isTest || count === DEV_SEEDS.count) {
    const file = join(RESULTS_DIR, isTest ? `${TEST_PREFIX}${report.date}-${commit.slice(0, 8)}.json` : DEV_FILE);
    writeFileSync(file, toJson(report));
    console.log(`\nwritten: ${file.replace(process.cwd(), '.')}`);
  }
  console.log(`${report.seconds} s, git ${commit?.slice(0, 8)}${commit?.includes('+') ? ' + uncommitted changes' : ''}`);
}

if (isMainThread && process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err) => { console.error(err.message); process.exit(1); });
}
