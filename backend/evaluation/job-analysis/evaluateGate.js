// Module 6: THE ONE EXPLORATORY RUN of the reject option. Run in.
// /backend, once, at a clean commit, after δ is fixed (config/jobAnalyzer.js NB_MIN_EVIDENCE):
//   npm run jobs:evaluate-gate -- --file evaluation/job-analysis/data/benchmark/test.benchmark.csv
//
// Exploratory, after the confirmatory test; synthetic results only. It changes nothing of the confirmatory test (its results
// file and its conclusions stay). Test file: the methods rules, hybrid and hybrid_gated with the live model and δ; accuracy,
// coverage and selective accuracy on the items with a trade, the share of "none" items given a trade, each with a
// Wilson 95% interval; McNemar's exact test hybrid vs hybrid_gated (exploratory: no Holm correction, no claim).
// Check set (benchmark/irrelevant-check-v1.csv, synthetic): the share of texts given ANY trade, per method, per script
// and per kind, with Wilson 95% intervals, and example texts that still get a trade.
// The test file is opened by this script only, and only through loadJobDataset; the report holds counts for it, never
// a text. It refuses: any file other than the split's test file (name and SHA-256), a model not trained on the split's
// development file, uncommitted changes, a missing δ, and a second run (an EXPLORATORY-GATE file already exists).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORY_IDS } from '../../config/skillTaxonomy.js';
import { LIVE_MODEL, NB_MIN_EVIDENCE } from '../../config/jobAnalyzer.js';
import { FILLER_WORDS_VERSION } from '../../config/fillerWords.js';
import { loadJobDataset, NONE } from './dataset.js';
import { buildSystems, EVALUATION_NOW } from './systems.js';
import { discordant, mcnemar, singleLabelReport, wilson } from './metrics.js';
import { CHECK_KINDS, CHECK_SCRIPTS, checkCheckSet, loadCheckSet } from './checkSet.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const SPLIT_FILE = 'BENCHMARK-split-2026-12-03-f3329b16.json';
const GATE_FILE = 'GATE-dev-2026-12-04.json';
export const EXPLORATORY_WARNING = 'exploratory, after the confirmatory test; synthetic results only';
export const GATE_METHODS = Object.freeze(['rules', 'hybrid', 'hybrid_gated']);
const EXAMPLES = 10;

const share = (withTrade, items) => ({ items, withTrade, share: items ? withTrade / items : null, wilson95: wilson(withTrade, items) });

// Pure: the numbers. testItems: the test file's items; checkItems: the check set's items.
export function gateEvaluation({ testItems, checkItems, model, minEvidence, now = EVALUATION_NOW }) {
  const systems = buildSystems({ model, now, minEvidence });
  const predict = (items) => Object.fromEntries(GATE_METHODS.map((m) => [m, items.map((it) => systems[m](it.text).category)]));

  const withTrade = testItems.filter((it) => it.gold.category !== NONE);
  const none = testItems.filter((it) => it.gold.category === NONE);
  const gold = withTrade.map((it) => it.gold.category);
  const onTrade = predict(withTrade);
  const onNone = predict(none);
  const test = Object.fromEntries(GATE_METHODS.map((m) => {
    const r = singleLabelReport(gold, onTrade[m], { order: CATEGORY_IDS });
    return [m, {
      items: r.items, correct: r.correct, answered: r.answered, wrong: r.answered - r.correct,
      accuracy: r.accuracy, wilson95: r.wilson95,
      coverage: r.coverage, coverageWilson95: wilson(r.answered, r.items),
      selectiveAccuracy: r.selectiveAccuracy, selectiveWilson95: wilson(r.correct, r.answered),
      noneGivenTrade: share(onNone[m].filter((p) => p !== null).length, none.length),
    }];
  }));
  const { b, c } = discordant(gold, onTrade.hybrid, onTrade.hybrid_gated);
  const paired = {
    a: 'hybrid', b: 'hybrid_gated', items: gold.length, ...mcnemar(b, c),
    note: 'exploratory: McNemar\'s exact test on the items with a trade; b = hybrid right and hybrid_gated wrong, c = the reverse; no Holm correction and no claim of entry 8',
  };

  const onCheck = predict(checkItems);
  const checkSet = Object.fromEntries(GATE_METHODS.map((m) => {
    const traded = checkItems.map((it, i) => ({ it, trade: onCheck[m][i] })).filter((x) => x.trade !== null);
    const part = (keep) => share(traded.filter((x) => keep(x.it)).length, checkItems.filter(keep).length);
    const byId = [...traded].sort((x, y) => (x.it.id < y.it.id ? -1 : 1));
    return [m, {
      any: share(traded.length, checkItems.length),
      byScript: Object.fromEntries(CHECK_SCRIPTS.map((s) => [s, part((it) => it.script === s)])),
      byKind: Object.fromEntries(CHECK_KINDS.map((k) => [k, part((it) => it.kind === k)])),
      examples: byId.slice(0, EXAMPLES).map(({ it, trade }) => ({ id: it.id, script: it.script, kind: it.kind, text: it.text, trade })),
      withTradeIds: byId.map(({ it }) => it.id),
    }];
  }));
  return { test, mcnemar: paired, checkSet };
}

export function gitInfo() {
  try {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: HERE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: HERE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() !== '';
    return { commit, dirty };
  } catch {
    return { commit: null, dirty: null };
  }
}

const splitInfo = () => JSON.parse(readFileSync(join(HERE, 'results', SPLIT_FILE), 'utf8'));

export function runEvaluateGate({
  testFile, checkFile = join(HERE, 'benchmark', 'irrelevant-check-v1.csv'), model = LIVE_MODEL, minEvidence = NB_MIN_EVIDENCE,
  expectTestSha256 = splitInfo().test.sha256, expectDevSha256 = splitInfo().dev.sha256, outDir = join(HERE, 'results'), git = gitInfo(),
}) {
  if (!git.commit || git.dirty !== false) throw new Error('jobs:evaluate-gate runs only at a clean commit (commit every change first; `git status` must be empty)');
  if (existsSync(outDir) && readdirSync(outDir).some((f) => f.startsWith('EXPLORATORY-GATE-'))) throw new Error('jobs:evaluate-gate runs once: an EXPLORATORY-GATE results file already exists');
  if (!Number.isFinite(minEvidence)) throw new Error('No δ: set NB_MIN_EVIDENCE first (npm run jobs:choose-gate)');
  if (expectDevSha256 && model.trainedOn?.sha256 !== expectDevSha256) throw new Error('The model was not trained on the split\'s development file');
  const check = loadCheckSet(checkFile);
  const data = loadJobDataset(testFile);
  if (data.kind !== 'benchmark' || data.file !== 'test.benchmark.csv') throw new Error(`jobs:evaluate-gate runs only on the test file (test.benchmark.csv), not on ${data.file}`);
  if (expectTestSha256 && data.sha256 !== expectTestSha256) throw new Error('This is not the test file of the split (its SHA-256 differs)');
  checkCheckSet(check.items, { benchmarkTexts: data.items.map((it) => it.text) });

  const numbers = gateEvaluation({ testItems: data.items, checkItems: check.items, model, minEvidence });
  return {
    synthetic: true,
    benchmark: true,
    exploratory: true,
    warning: EXPLORATORY_WARNING,
    protocol: 'Protocol changes 7 e',
    date: new Date().toISOString(),
    gitCommit: git.commit,
    minEvidence,
    gateFile: GATE_FILE,
    fillerWords: { version: FILLER_WORDS_VERSION },
    model: { modelId: model.modelId, params: model.params, trainedOn: model.trainedOn },
    methods: GATE_METHODS,
    testFile: {
      file: data.file, sha256: data.sha256, items: data.items.length,
      itemsWithTrade: data.items.filter((it) => it.gold.category !== NONE).length, itemsNone: data.items.filter((it) => it.gold.category === NONE).length,
    },
    test: numbers.test,
    mcnemar: numbers.mcnemar,
    checkSet: { file: check.file, sha256: check.sha256, items: check.items.length, synthetic: true, methods: numbers.checkSet },
  };
}

export function writeExploratoryResults(report, outDir = join(HERE, 'results')) {
  mkdirSync(outDir, { recursive: true });
  const path = join(outDir, `EXPLORATORY-GATE-${report.date.slice(0, 10)}-${report.gitCommit.slice(0, 8)}.json`);
  if (existsSync(path)) throw new Error('jobs:evaluate-gate runs once: the results file already exists');
  writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`);
  return path;
}

const pct = (x) => (x === null || x === undefined ? '  n/a' : `${(x * 100).toFixed(1).padStart(5)}%`);
const ci = (w) => `[${pct(w.low).trim()}, ${pct(w.high).trim()}]`;

export function printExploratory(r) {
  console.log(`\n*** ${r.warning.toUpperCase()} ***\n`);
  console.log(`δ = ${r.minEvidence} (${r.gateFile}); model ${r.model.modelId}; filler list ${r.fillerWords.version}; commit ${r.gitCommit}`);
  console.log(`Test file ${r.testFile.file} (${r.testFile.items} items: ${r.testFile.itemsWithTrade} with a trade, ${r.testFile.itemsNone} "none")\n`);
  console.log('method         accuracy [95%]               coverage [95%]               selective acc. [95%]         trades on "none" [95%]');
  for (const m of r.methods) {
    const t = r.test[m];
    const cell = (x, w) => `${pct(x)} ${ci(w)}`.padEnd(28);
    console.log(`${m.padEnd(14)} ${cell(t.accuracy, t.wilson95)} ${cell(t.coverage, t.coverageWilson95)} ${cell(t.selectiveAccuracy, t.selectiveWilson95)} ${t.noneGivenTrade.withTrade}/${t.noneGivenTrade.items} ${pct(t.noneGivenTrade.share)} ${ci(t.noneGivenTrade.wilson95)}`);
  }
  const p = r.mcnemar;
  console.log(`\nMcNemar exact, hybrid vs hybrid_gated (exploratory): b = ${p.b}, c = ${p.c}, exact p = ${p.exactP.toPrecision(3)}`);
  console.log(`\nCheck set ${r.checkSet.file} (${r.checkSet.items} synthetic irrelevant texts): share given ANY trade`);
  for (const m of r.methods) {
    const c = r.checkSet.methods[m];
    console.log(`  ${m.padEnd(14)} ${c.any.withTrade}/${c.any.items} ${pct(c.any.share)} ${ci(c.any.wilson95)}`);
    console.log(`    by script: ${Object.entries(c.byScript).map(([k, v]) => `${k} ${v.withTrade}/${v.items}`).join(', ')}`);
    console.log(`    by kind:   ${Object.entries(c.byKind).map(([k, v]) => `${k} ${v.withTrade}/${v.items}`).join(', ')}`);
    for (const e of c.examples) console.log(`      ${e.id} ${e.script}/${e.kind} -> ${e.trade}: ${e.text}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i === -1 ? undefined : process.argv[i + 1]; };
  if (!arg('file')) {
    console.error('Usage: npm run jobs:evaluate-gate -- --file <test.benchmark.csv>');
    process.exit(1);
  }
  try {
    const report = runEvaluateGate({ testFile: arg('file') });
    printExploratory(report);
    console.log(`\nSaved: ${writeExploratoryResults(report)}`);
  } catch (err) {
    console.error(`The exploratory run failed: ${err.message}`);
    process.exit(1);
  }
}
