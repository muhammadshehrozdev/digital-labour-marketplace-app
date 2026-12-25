// Module 6: chooses δ of the classifier's reject option, on the
// DEVELOPMENT file of the synthetic benchmark only. Run in ./backend:
//   npm run jobs:choose-gate -- --file evaluation/job-analysis/data/benchmark/dev.benchmark.csv [--note "<what changed>"]
//
// The official grouped 5 folds of cv.js (seed 20261124); inside each fold the classifier is retrained on the other
// folds with the live settings (alpha 0.5, ngram 2, minDf 2), and hybrid_gated is applied to each held-out item at
// every δ of the grid (and the plain hybrid, for comparison). Rule: the SMALLEST δ for which the method suggests a
// trade for at most 10% of the development "none" items (every trade it gives counts, a word-list trade too); if no δ
// qualifies, 3.0. Writes results/GATE-dev-<date>.json: every δ's counts, the chosen δ, the filler list's version and
// the Git commit; counts only, never a text. A second run on the same day (after a change of the filler list, allowed
// only before the exploratory run) keeps the earlier run in `history`.
// It refuses every file except the development file the live model was trained on (the same checks as train.js, and
// the file's SHA-256 against the live model's trainedOn.sha256).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeJob } from '../../services/jobAnalyzer/index.js';
import { FILLER_WORDS, FILLER_WORDS_VERSION } from '../../config/fillerWords.js';
import { LIVE_MODEL } from '../../config/jobAnalyzer.js';
import { loadJobDataset, NONE } from './dataset.js';
import { assignFolds, examplesFor, trainFold, FOLDS } from './cv.js';
import { BENCHMARK_DEV_FILE } from './train.js';
import { EVALUATION_NOW } from './systems.js';
import { SEED } from './metrics.js';

const HERE = dirname(fileURLToPath(import.meta.url));
export const GATE_GRID = Object.freeze([1.0, 1.5, 2.0, 2.5, 3.0]);
export const GATE_MAX_NONE_SHARE = 0.1;
export const GATE_FALLBACK = 3.0;
export const LIVE_PARAMS = Object.freeze({ alpha: 0.5, ngram: 2, minDf: 2 });
const TOL = 1e-9;
export const GATE_WARNING = 'SYNTHETIC BENCHMARK, development file only: these counts choose δ of the reject option (Protocol changes 7 c); they are not results.';

// One method's counts over the held-out predictions. pred: the trade or null; rules: the word lists' trade or null.
function counts(rows, predOf) {
  const out = { suggestionsOnNone: 0, correctTrade: 0, wrongTrade: 0, noTradeOnTradeItems: 0, classifier: { items: 0, onNone: 0, correct: 0, wrong: 0 } };
  for (const r of rows) {
    const p = predOf(r);
    if (r.gold === NONE) {
      if (p !== null) out.suggestionsOnNone += 1;
    } else if (p === null) out.noTradeOnTradeItems += 1;
    else if (p === r.gold) out.correctTrade += 1;
    else out.wrongTrade += 1;
    // the classifier's own suggestions: the items where the word lists give no trade
    if (r.rules === null) {
      out.classifier.items += 1;
      if (p !== null && r.gold === NONE) out.classifier.onNone += 1;
      else if (p !== null && p === r.gold) out.classifier.correct += 1;
      else if (p !== null) out.classifier.wrong += 1;
    }
  }
  return out;
}

// rows: [{ delta, suggestionsOnNone }] in grid order; noneItems: the number of development "none" items.
export function chooseDelta(rows, noneItems) {
  if (!(noneItems > 0)) throw new Error('The development file has no "none" item: the rule cannot be applied');
  const qualifying = rows.filter((r) => r.suggestionsOnNone / noneItems <= GATE_MAX_NONE_SHARE + TOL).map((r) => r.delta);
  if (qualifying.length === 0) return { delta: GATE_FALLBACK, qualifying, reason: `no δ qualifies (every δ gives a trade for more than ${GATE_MAX_NONE_SHARE * 100}% of the ${noneItems} "none" items): ${GATE_FALLBACK}` };
  const delta = Math.min(...qualifying);
  const r = rows.find((x) => x.delta === delta);
  return { delta, qualifying, reason: `the smallest δ with trades on at most ${GATE_MAX_NONE_SHARE * 100}% of the ${noneItems} "none" items (${r.suggestionsOnNone} = ${(100 * r.suggestionsOnNone / noneItems).toFixed(1)}%)` };
}

// items: the development file's items. Every held-out item is predicted once, by its fold's model.
export function gateTable(items, { grid = GATE_GRID, params = LIVE_PARAMS, seed = SEED, folds = FOLDS, now = EVALUATION_NOW } = {}) {
  const examples = examplesFor(items, 'category');
  const foldOf = assignFolds(examples, { label: 'category', seed, folds });
  const rows = [];
  for (let k = 0; k < folds; k += 1) {
    const held = examples.filter((e) => foldOf.get(e.id) === k);
    if (held.length === 0) continue;
    const model = trainFold(examples, foldOf, k, params, 'category');
    for (const e of held) {
      rows.push({
        id: e.id,
        gold: e.label,
        rules: analyzeJob(e.text, { now }).category.suggested,
        hybrid: analyzeJob(e.text, { now, method: 'hybrid', model }).category.suggested,
        gated: grid.map((minEvidence) => analyzeJob(e.text, { now, method: 'hybrid_gated', model, minEvidence }).category.suggested),
      });
    }
  }
  const noneItems = rows.filter((r) => r.gold === NONE).length;
  return {
    items: rows.length,
    noneItems,
    rulesTradeOnNone: rows.filter((r) => r.gold === NONE && r.rules !== null).length,
    hybrid: counts(rows, (r) => r.hybrid),
    rows: grid.map((delta, j) => ({ delta, ...counts(rows, (r) => r.gated[j]) })),
  };
}

function gitInfo() {
  try {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: HERE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: HERE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() !== '';
    return { commit, dirty };
  } catch {
    return { commit: null, dirty: null };
  }
}

// expectSha256: the development file's SHA-256 (default: the live model's trainedOn.sha256); null skips that check
// (the tests' fixtures).
export function runChooseGate({ file, expectSha256 = LIVE_MODEL.trainedOn?.sha256 ?? null, note = null }) {
  const data = loadJobDataset(file);
  if (data.kind !== 'benchmark') throw new Error('jobs:choose-gate runs only on the development file of the synthetic benchmark (first line "# SYNTHETIC BENCHMARK")');
  if (data.file !== BENCHMARK_DEV_FILE) throw new Error(`jobs:choose-gate runs only on the development file (${BENCHMARK_DEV_FILE}, written by jobs:split), not on ${data.file}`);
  if (expectSha256 && data.sha256 !== expectSha256) throw new Error('This is not the development file the live model was trained on (its SHA-256 differs from the model\'s trainedOn.sha256)');
  const table = gateTable(data.items);
  const chosen = chooseDelta(table.rows, table.noneItems);
  const git = gitInfo();
  return {
    synthetic: true,
    benchmark: true,
    warning: GATE_WARNING,
    protocol: 'Protocol changes 7 c',
    date: new Date().toISOString(),
    gitCommit: git.commit,
    gitDirty: git.dirty,
    dataset: {
      file: data.file, sha256: data.sha256, items: data.items.length, itemsNone: data.items.filter((it) => it.gold.category === NONE).length,
      situations: new Set(data.items.map((it) => it.situation)).size,
    },
    fillerWords: { version: FILLER_WORDS_VERSION, words: FILLER_WORDS.size },
    grid: GATE_GRID,
    params: LIVE_PARAMS,
    folds: FOLDS,
    seed: SEED,
    rule: { maxNoneShare: GATE_MAX_NONE_SHARE, fallback: GATE_FALLBACK, text: 'the smallest δ for which hybrid_gated suggests a trade for at most 10% of the development "none" items; if none qualifies, 3.0' },
    ...table,
    chosen,
    ...(note ? { note } : {}),
  };
}

export function writeGateResults(report, outDir = join(HERE, 'results')) {
  mkdirSync(outDir, { recursive: true });
  const path = join(outDir, `GATE-dev-${report.date.slice(0, 10)}.json`);
  let history = [];
  if (existsSync(path)) {
    const before = JSON.parse(readFileSync(path, 'utf8'));
    const { history: older = [], ...rest } = before;
    history = [...older, { date: rest.date, gitCommit: rest.gitCommit, gitDirty: rest.gitDirty, fillerWords: rest.fillerWords, chosen: rest.chosen, rows: rest.rows, ...(rest.note ? { note: rest.note } : {}) }];
  }
  writeFileSync(path, `${JSON.stringify({ ...report, ...(history.length ? { history } : {}) }, null, 2)}\n`);
  return path;
}

const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(1)}%` : 'n/a');

export function printGateReport(r) {
  console.log(`\n*** ${r.warning} ***\n`);
  console.log(`File ${r.dataset.file} (${r.dataset.items} items, ${r.dataset.itemsNone} "none"; sha256 ${r.dataset.sha256.slice(0, 12)}…), ${r.folds} grouped folds, seed ${r.seed}, alpha ${r.params.alpha}, ngram ${r.params.ngram}, minDf ${r.params.minDf}`);
  console.log(`Filler list ${r.fillerWords.version} (${r.fillerWords.words} words); commit ${r.gitCommit ?? 'unknown'}${r.gitDirty ? ' (uncommitted changes!)' : ''}`);
  console.log(`Word-list trades on "none" items (never gated): ${r.rulesTradeOnNone}\n`);
  console.log('method          trades on "none"   correct trade   wrong trade   no trade (trade items)   classifier only: on "none" / correct / wrong');
  const line = (name, c) => console.log(`${name.padEnd(15)} ${`${c.suggestionsOnNone} (${pct(c.suggestionsOnNone, r.noneItems)})`.padEnd(18)} ${String(c.correctTrade).padEnd(15)} ${String(c.wrongTrade).padEnd(13)} ${String(c.noTradeOnTradeItems).padEnd(24)} ${c.classifier.onNone} / ${c.classifier.correct} / ${c.classifier.wrong}`);
  line('hybrid', r.hybrid);
  for (const row of r.rows) line(`gated δ = ${row.delta.toFixed(1)}`, row);
  console.log(`\nChosen δ = ${r.chosen.delta}: ${r.chosen.reason}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i === -1 ? undefined : process.argv[i + 1]; };
  if (!arg('file')) {
    console.error('Usage: npm run jobs:choose-gate -- --file <dev.benchmark.csv> [--note "<what changed>"]');
    process.exit(1);
  }
  try {
    const report = runChooseGate({ file: arg('file'), note: arg('note') ?? null });
    printGateReport(report);
    console.log(`\nSaved: ${writeGateResults(report)}`);
  } catch (err) {
    console.error(`Choosing δ failed: ${err.message}`);
    process.exit(1);
  }
}
