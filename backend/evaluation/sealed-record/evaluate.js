// Runs the sealed-record evaluation by simulated attacks.
// Run in .\backend:
//   npm run evaluate:sealed-record                         development seeds (as often as needed)
//   npm run evaluate:sealed-record -- --protocol test      the test seeds, ONCE
//   option: --seeds <n>                                    (development runs only)
//
// EVERY NUMBER THIS PRINTS IS A SIMULATION RESULT: our own attacks on made-up bookings. Never a real-world result.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import mongoose from 'mongoose';
import { computeHash } from '../../services/auditChain.js';
import { buildEntry } from '../../services/record/entry.js';
import { signSeal } from '../../services/record/seal.js';
import { checkRecord, indexLog } from '../../services/record/check.js';
import { createRng } from '../reputation/rng.js';
import { gitCommit, toJson } from '../matching/evaluate.js';
import { DEV_SEEDS, FROZEN, RECEIPTS, SIM, TEST_SEEDS, seedList } from './config.js';
import { ATTACKS, PARTS, attack, inventedReceipts, keptPhotosOf, targetsOf } from './attacks.js';
import { METHODS, checksOf, receiptAnswer, verdicts } from './methods.js';
import { decide } from './decide.js';
import { recordInput, simulateYear } from './world.js';

const HERE = dirname(fileURLToPath(import.meta.url));
export const RESULTS_DIR = join(HERE, 'results');
export const TEST_PREFIX = 'SIMULATION-seal-test-';

// ---- honest years ----
const count = (list, f) => list.filter(f).length;
function honestChecks(world) {
  const checks = checksOf(world);
  const states = [...checks.codes()].map((code) => checks.result(code).state);
  return {
    checks,
    row: {
      bookings: states.length, sealed: count(states, (s) => s === 'sealed'), none: count(states, (s) => s === 'none'), incomplete: count(states, (s) => s === 'incomplete'),
      changed: count(states, (s) => s === 'changed'), waiting: count(states, (s) => s === 'waiting'), logOk: checks.chain.result().ok ? 1 : 0, checks: 1,
      receipts: world.receipts.length, receiptsWrong: count(world.receipts, (r) => receiptAnswer(checks, r.text) !== 'match'),
    },
  };
}
const addRow = (a, b) => Object.fromEntries(Object.keys(b).map((k) => [k, (a?.[k] ?? 0) + b[k]]));
function honestYear(seed, crash, bookings) {
  let total = null;
  const world = simulateYear({ seed, crash, bookings, onMoment: (w) => { total = addRow(total, honestChecks({ ...w, db: { ...w.db, log: [...w.db.log] } }).row); } });
  const end = honestChecks(world);
  return { world, checks: end.checks, row: addRow(total, end.row) };
}

// ---- does the check name the right part? (power 1) ----
export function namesPart(result, name, photos) {
  if (PARTS[name] !== 'photo') return result.problems.some((p) => p.part === PARTS[name]);
  return photos.every((id) => result.problems.some((p) => p.key === `photo_added:${id}` && p.part === 'photo'));
}

const RANK = { none: 0, receipt: 1, incomplete: 2, changed: 3 };
const weakest = (states) => states.reduce((a, b) => (RANK[b] < RANK[a] ? b : a));

// ---- how many receipts must be checked? ----
// holders: for each receipt that would answer "problem", the person who has it. The chance over many draws that at least one is checked.
export function receiptChances({ holders, people, rng, shares = RECEIPTS.shares, draws = RECEIPTS.draws }) {
  const owners = new Set(holders);
  const share = (hit) => { let hits = 0; for (let i = 0; i < draws; i += 1) if (hit()) hits += 1; return hits / draws; };
  return {
    independent: shares.map((r) => share(() => holders.some(() => rng.next() < r))),
    people: shares.map((r) => share(() => rng.shuffle(people).slice(0, Math.max(1, Math.round(people.length * r))).some((id) => owners.has(id)))),
  };
}

function sizes(world) {
  const { BSON } = mongoose.mongo;
  const id = new BSON.ObjectId('0'.repeat(24));
  const size = (doc) => BSON.calculateObjectSize({ _id: id, ...doc });
  const entries = [...world.db.entries.values()].flat();
  const bookings = [...world.db.entries.values()].filter((l) => l.length).length;
  const log = world.db.log.filter((l) => l.action === 'record.sealed');
  return {
    entriesPerBooking: entries.length / bookings,
    entryBytesPerBooking: entries.reduce((s, e) => s + size({ ...e, eventAt: new Date(e.eventAt), sealedAt: new Date(e.sealedAt) }), 0) / bookings,
    logBytesPerBooking: log.reduce((s, l) => s + size(l), 0) / bookings,
  };
}

export function evaluateSeed(seed, { bookings = SIM.bookings } = {}) {
  const first = honestYear(seed, false, bookings);
  const second = honestYear(seed, true, bookings);
  const { world, checks } = first;
  const rng = createRng(seed ^ 0x4ece);
  const targets = targetsOf(world);
  const oldWorlds = Object.fromEntries(Object.entries(targets).map(([where, code]) => [where, simulateYear({ seed, stopBefore: code, bookings })]));
  const attacks = {};
  for (const { name, power } of ATTACKS) {
    for (const [where, code] of Object.entries(targets)) {
      const ways = attack(world, name, power, code, { oldWorld: oldWorlds[where] }).map((state) => checksOf(state, checks));
      const found = ways.map((c) => verdicts(c, world.receipts));
      attacks[`${name}|${power}|${where}`] = {
        ...Object.fromEntries(METHODS.map((m) => [m, weakest(found.map((f) => f[m]))])),
        ...(power === 1 && PARTS[name] ? { named: ways.every((c) => namesPart(c.result(code), name, keptPhotosOf(world, name, code))) ? 1 : 0 } : {}),
      };
    }
  }
  const receipts = Object.fromEntries(RECEIPTS.later.map((later) => {
    const after = checksOf(attack(world, 'price', 3, world.plans.at(-1 - later).code)[0], checks);
    const holders = world.receipts.filter((r) => receiptAnswer(after, r.text) === 'problem').map((r) => r.holder);
    return [later, { problems: holders.length, holders: new Set(holders).size, ...receiptChances({ holders, people: world.people, rng }) }];
  }));
  const invented = inventedReceipts(world, rng);
  return {
    honest: { first: first.row, second: { ...second.row, crashes: second.world.crashes } },
    honestMethods: { first: verdicts(checks, world.receipts), second: verdicts(second.checks, second.world.receipts) },
    invented: { tried: invented.length, accepted: count(invented, (text) => receiptAnswer(checks, text) !== 'not_ours') },
    attacks, receipts, size: { ...sizes(world), logEntries: world.db.log.length },
  };
}

// Milliseconds on this machine, without the database: seal one entry (build it, hash its log entry, sign), check one booking.
export function measureTime(seed) {
  const world = simulateYear({ seed });
  const entries = [...world.db.entries.values()].flat();
  const started = performance.now();
  for (const e of entries) {
    const entry = buildEntry(e);
    const l = world.db.log[e.register.seq - 1];
    signSeal(world.newKey, entry.entryHash, { seq: l.seq, hash: computeHash(l) });
  }
  const sealed = performance.now();
  // as the website does it for one booking: only the log entries of this booking are read
  const inputs = [...world.db.bookings.keys()].map((code) => [code, world.db.log.filter((l) => l.action === 'record.sealed' && l.details.code === code)]);
  const checking = performance.now();
  for (const [code, log] of inputs) checkRecord(recordInput(world, code, indexLog(log)));
  return { entries: entries.length, bookings: inputs.length, sealMs: (sealed - started) / entries.length, checkMs: (performance.now() - checking) / inputs.length, machine: `${cpus()[0]?.model ?? 'unknown'}, Node ${process.version}` };
}

// ---- the freeze ----
const FILES = ['../../services/auditChain.js', '../../services/record/entry.js', '../../services/record/seal.js', '../../services/record/events.js', '../../services/record/check.js',
  'config.js', 'ledger.js', 'world.js', 'attacks.js', 'methods.js', 'decide.js', 'evaluate.js'];
const frozenText = (text) => text.replaceAll('\r\n', '\n').replace(/export const FROZEN = [^;]*;/, ''); // config.js without the freeze itself
export const fingerprint = () => Object.fromEntries(FILES.map((f) => [f.replace('../../', ''), createHash('sha256').update(frozenText(readFileSync(join(HERE, f), 'utf8'))).digest('hex').slice(0, 16)]));

export function testRefusal({ frozen = FROZEN, files, commit, existing = [] }) {
  if (!frozen) return 'nothing is frozen yet (FROZEN is null in evaluation/sealed-record/config.js).';
  const different = Object.keys(files).filter((f) => frozen.files[f] !== files[f]);
  if (different.length) return `these files changed after the freeze: ${different.join(', ')}.`;
  if (!commit || commit.includes('+uncommitted')) return 'commit first: the test run must name a clean commit.';
  if (existing.length) return `a test result already exists (${existing.join(', ')}). The test run happens ONCE.`;
  return null;
}

// ---- one seed is one task; the seeds run on several threads ----
function runAll(seeds, threads, onDone) {
  const results = new Array(seeds.length);
  let next = 0;
  return Promise.all(Array.from({ length: Math.min(threads, seeds.length) }, () => new Promise((done, fail) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { sealedRecordPool: true } });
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
if (!isMainThread && workerData?.sealedRecordPool) {
  parentPort.on('message', (m) => { if (m === null) process.exit(0); parentPort.postMessage({ index: m.index, result: evaluateSeed(m.seed) }); });
}

// ---- all seeds together ----
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const round = (x) => Math.round(x * 1e6) / 1e6;
export function combine(runs) {
  const share = (xs, value) => round(count(xs, (x) => x === value) / xs.length);
  const sum = (pick) => runs.map(pick).reduce(addRow, null);
  return {
    honest: { first: sum((r) => r.honest.first), second: sum((r) => r.honest.second) },
    honestMethods: Object.fromEntries(['first', 'second'].map((w) => [w, Object.fromEntries(METHODS.map((m) => { const xs = runs.map((r) => r.honestMethods[w][m]); return [m, { changed: share(xs, 'changed'), incomplete: share(xs, 'incomplete'), receipt: share(xs, 'receipt') }]; }))])),
    invented: sum((r) => r.invented),
    attacks: Object.fromEntries(Object.keys(runs[0].attacks).map((id) => [id, {
      ...Object.fromEntries(METHODS.map((m) => { const xs = runs.map((r) => r.attacks[id][m]); return [m, { changed: share(xs, 'changed'), incomplete: share(xs, 'incomplete'), ...(m === 'sealed_receipts' ? { receipt: share(xs, 'receipt') } : {}) }]; })),
      ...('named' in runs[0].attacks[id] ? { named: round(mean(runs.map((r) => r.attacks[id].named))) } : {}),
    }])),
    receipts: Object.fromEntries(RECEIPTS.later.map((later) => {
      const of = (pick) => runs.map((r) => pick(r.receipts[later]));
      const cells = (kind) => Object.fromEntries(RECEIPTS.shares.map((r, i) => { const xs = of((x) => x[kind][i]); return [r, { mean: round(mean(xs)), min: Math.min(...xs), perSeed: xs }]; }));
      return [later, { problems: round(mean(of((x) => x.problems))), holders: round(mean(of((x) => x.holders))), independent: cells('independent'), people: cells('people') }];
    })),
    size: Object.fromEntries(Object.keys(runs[0].size).map((k) => [k, round(mean(runs.map((r) => r.size[k])))])),
  };
}

export async function evaluateAll({ seeds, threads = Math.max(1, Math.min(3, availableParallelism() - 1)), onDone = () => {} }) {
  const body = combine(await runAll(seeds, threads, onDone));
  return { ...body, time: measureTime(seeds[0]) };
}

// ---- printing ----
const pct = (x) => (x === 0 ? '0' : x === 1 ? '1' : x.toFixed(2));
const cell = (c) => [c.changed && `${pct(c.changed)} chg`, c.incomplete && `${pct(c.incomplete)} inc`, c.receipt && `${pct(c.receipt)} rcpt`].filter(Boolean).join(' ') || '-';
export function printReport(report, log = console.log) {
  log(`SIMULATION RESULTS, ${report.protocol}: seeds ${report.seeds.first}..${report.seeds.last}. chg = changed, inc = incomplete, rcpt = only a receipt.`);
  log(`honest, first world:  ${JSON.stringify(report.honest.first)}\nhonest, second world: ${JSON.stringify(report.honest.second)}\ninvented receipts:    ${JSON.stringify(report.invented)}`);
  log(`${'attack|power|target'.padEnd(30)}${METHODS.map((m) => m.padStart(18)).join('')}  named`);
  for (const [id, a] of Object.entries(report.attacks)) log(`${id.padEnd(30)}${METHODS.map((m) => cell(a[m]).padStart(18)).join('')}  ${a.named ?? ''}`);
  for (const kind of ['independent', 'people']) {
    log(`\nprice attack with the key, receipts checked (${kind}); later bookings by share\n${''.padEnd(8)}${RECEIPTS.shares.map((r) => String(r).padStart(9)).join('')}`);
    for (const [later, r] of Object.entries(report.receipts)) log(`${later.padEnd(8)}${RECEIPTS.shares.map((s) => r[kind][s].mean.toFixed(3).padStart(9)).join('')}   (${r.problems.toFixed(0)} receipts of ${r.holders.toFixed(0)} people would answer "problem")`);
  }
  log(`\nsize: ${JSON.stringify(report.size)}\ntime: ${JSON.stringify(report.time)}`);
  for (const h of report.hypotheses) log(`${h.id} ${h.met ? 'met' : 'NOT MET'}: ${h.text}${h.failed.length ? `\n   ${h.failed.slice(0, 8).join('\n   ')}` : ''}`);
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
  const range = isTest ? TEST_SEEDS : { ...DEV_SEEDS, count: Math.min(DEV_SEEDS.count, Number.parseInt(value('--seeds') ?? DEV_SEEDS.count, 10)) };
  const seeds = seedList(range);
  const started = new Date();
  const body = await evaluateAll({ seeds, onDone: (seed) => console.error(`seed ${seed} done`) });
  const report = {
    label: 'SIMULATION',
    warning: 'SIMULATION RESULTS: our own attacks on made-up bookings. They show which cases the design and the code cover; they are not real-world results.',
    protocol: isTest ? 'seal-test (pre-registered, one run)' : 'development seeds',
    date: started.toISOString().slice(0, 10), startedAt: started.toISOString(), seconds: Math.round((Date.now() - started) / 1000), gitCommit: commit,
    seeds: { first: seeds[0], last: seeds.at(-1), count: seeds.length }, simulation: SIM, files: fingerprint(),
    ...body, hypotheses: decide(body),
  };
  printReport(report);
  if (isTest) {
    const file = join(RESULTS_DIR, `${TEST_PREFIX}${report.date}-${commit.slice(0, 8)}.json`);
    writeFileSync(file, toJson(report));
    console.log(`\nwritten: ${file.replace(process.cwd(), '.')}`);
  }
  console.log(`${report.seconds} s, git ${commit?.slice(0, 8)}${commit?.includes('+') ? ' + uncommitted changes' : ''}`);
}

if (isMainThread && process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err) => { console.error(err.message); process.exit(1); });
}
