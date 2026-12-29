// Runs the evaluation of the claim finder on the team's own SYNTHETIC statements.
//   npm run evaluate:claims                                  the development statements; "model" and "both" by cross-validation
//   npm run evaluate:claims -- --protocol synthetic-test     the test statements, ONCE
// A report holds ids, labels and counts, never a sentence or a found word.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareClaim } from '../../services/dispute/compare.js';
import { findClaims } from '../../services/dispute/claims/find.js';
import { checkClaimModel } from '../../services/dispute/claims/model.js';
import { gitCommit, toJson } from '../matching/evaluate.js';
import { FROZEN, MODEL_FILE } from './config.js';
import { FILES, HERE, parseStatements } from './dataset.js';
import { decide, intervals, scoreMethod } from './metrics.js';
import { foldsBySituation, loadDevelopment, trainModel } from './train.js';

export const METHODS = Object.freeze(['card', 'rules', 'model', 'both']);
const RESULTS_DIR = join(HERE, 'results');
const TEST_PREFIX = 'SYNTHETIC-claims-test-';
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// ---- the claims that each method finds, compared with the facts of the case ----
const withResult = (claims, it) => claims.map(({ kind, amount, who }) => ({ kind, amount, who, result: compareClaim({ kind, amount, who }, it.by, it.facts).result }));
// modelOf: the model that may judge this statement (always the same one, or the one that did not see its case)
export function foundBy(items, model, modelOf = () => model) {
  const run = (method, card) => items.map((it) => withResult(findClaims(it.text, { card: card ? it.person.main : null, method, model: modelOf(it) }), it));
  return {
    withCard: Object.fromEntries(METHODS.map((m) => [m, run(m, true)])),
    withoutCard: Object.fromEntries(METHODS.filter((m) => m !== 'card').map((m) => [m, run(m, false)])),
  };
}

export function buildReport({ items, found, protocol, commit, started, files = {} }) {
  const gold = items.map((it) => it.person.claims.map(({ kind, amount = null, who = null, result }) => ({ kind, amount, who, result })));
  const scored = (lists) => items.map((it, i) => ({ id: it.id, situation: it.situation, script: it.script, gold: gold[i], found: lists[i] }));
  const mine = Object.fromEntries(METHODS.map((m) => [m, scored(found.withCard[m])]));
  const methods = Object.fromEntries(METHODS.map((m) => [m, { ...scoreMethod(mine[m]), intervals: intervals(mine[m]) }]));
  const difference = (a, b) => intervals(mine[a], { against: mine[b] }).difference;
  const differences = { rulesMinusCard: difference('rules', 'card'), bothMinusRules: difference('both', 'rules'), modelMinusRules: difference('model', 'rules') };
  return {
    label: 'SYNTHETIC', synthetic: true,
    warning: 'SYNTHETIC RESULTS: made-up cases and sentences, written for this project by an automatic writer. Not real users, not real disputes.',
    protocol, date: started.toISOString().slice(0, 10), startedAt: started.toISOString(), gitCommit: commit, modelFile: MODEL_FILE, files,
    cases: new Set(items.map((it) => it.situation)).size, methods,
    withoutCard: Object.fromEntries(Object.entries(found.withoutCard).map(([m, lists]) => [m, scoreMethod(scored(lists))])),
    differences,
    hypotheses: decide({ ...differences, wrongDifferentPer100: Object.fromEntries(['rules', 'model', 'both'].map((m) => [m, methods[m].wrongDifferent.per100])) }),
    statements: items.map((it, i) => ({ id: it.id, gold: gold[i], found: Object.fromEntries(METHODS.map((m) => [m, found.withCard[m][i]])) })),
  };
}

// ---- the freeze ----
const CODE = ['../../config/claims.js', '../../config/claimPhrases.js', '../../config/claimNumbers.js', '../../services/dispute/facts.js', '../../services/dispute/compare.js',
  '../../services/dispute/claims/amounts.js', '../../services/dispute/claims/words.js', '../../services/dispute/claims/rules.js', '../../services/dispute/claims/model.js', '../../services/dispute/claims/find.js',
  '../../services/skillExtractor/normalize.js', 'config.js', 'dataset.js', 'metrics.js', 'train.js', 'evaluate.js',
  `models/${MODEL_FILE}`, 'benchmark/situations-v1.json', 'benchmark/statements-v1.csv', 'benchmark/split-v1.json'];
// config.js without the freeze itself
const frozenText = (text) => text.replaceAll('\r\n', '\n').replace(/export const FROZEN = [^;]*;/, '');
export const fingerprint = () => Object.fromEntries(CODE.map((f) => [f.replace('../../', ''), sha256(frozenText(readFileSync(join(HERE, f), 'utf8'))).slice(0, 16)]));

export function testRefusal({ frozen = FROZEN, files, commit, existing = [] }) {
  if (!frozen) return 'nothing is frozen yet (FROZEN is null in evaluation/claims/config.js).';
  const different = [...new Set([...Object.keys(files), ...Object.keys(frozen.files)])].filter((f) => frozen.files[f] !== files[f]);
  if (different.length) return `these files changed after the freeze: ${different.join(', ')}.`;
  if (!commit || commit.includes('+uncommitted')) return 'commit first: the test run must name a clean commit.';
  if (existing.length) return `a test result already exists (${existing.join(', ')}). The test run happens ONCE.`;
  return null;
}

// ---- output ----
const f3 = (x) => x.toFixed(3);
export function printReport(report, log = console.log) {
  log(`SYNTHETIC RESULTS, ${report.protocol}: ${report.statements.length} statements, ${report.cases} made-up cases`);
  log('method  complete result: P     R     F1 [95% interval]     | kinds: P   R     F1    macro | amounts right | wrong "something else" per 100 [95%]');
  const row = (name, m) => log(`${name.padEnd(12)} ${f3(m.complete.precision)} ${f3(m.complete.recall)} ${f3(m.complete.f1)}${m.intervals ? ` [${f3(m.intervals.f1.low)}, ${f3(m.intervals.f1.high)}]` : ''.padEnd(15)} | ${f3(m.kinds.precision)} ${f3(m.kinds.recall)} ${f3(m.kinds.f1)} ${f3(m.macroF1)} | ${m.amounts.right} of ${m.amounts.found} | ${m.wrongDifferent.count}: ${m.wrongDifferent.per100.toFixed(2)}${m.intervals ? ` [${m.intervals.wrongDifferentPer100.low.toFixed(2)}, ${m.intervals.wrongDifferentPer100.high.toFixed(2)}]` : ''}`);
  for (const [name, m] of Object.entries(report.methods)) row(name, m);
  log('without the card:');
  for (const [name, m] of Object.entries(report.withoutCard)) row(name, m);
  log('F1 of the complete result by way of writing:');
  for (const [name, m] of Object.entries(report.methods)) log(`${name.padEnd(12)} ${Object.entries(m.scripts).map(([s, x]) => `${s} ${f3(x.complete.f1)}`).join('  ')}`);
  for (const [name, d] of Object.entries(report.differences)) log(`${name}: ${f3(d.value)} [${f3(d.low)}, ${f3(d.high)}]`);
  for (const h of report.hypotheses) log(`${h.id} ${h.met ? 'met' : 'NOT MET'}: ${h.text}${h.failed.length ? ` (${h.failed.join('; ')})` : ''}`);
}

// ---- the program ----
function testItems() {
  const csv = readFileSync(FILES.statements, 'utf8');
  const split = JSON.parse(readFileSync(FILES.split, 'utf8'));
  if (sha256(csv) !== split.statementsSha256) throw new Error('the statements are not the ones that were split');
  const cases = new Map(JSON.parse(readFileSync(FILES.situations, 'utf8')).situations.filter((s) => split.test.includes(s.id)).map((s) => [s.id, s]));
  return parseStatements(csv).filter((r) => cases.has(r.situation)).map((r) => ({ ...r, person: cases.get(r.situation).people[r.by], facts: cases.get(r.situation).facts }));
}
function main(argv) {
  const at = argv.indexOf('--protocol');
  const protocol = at >= 0 ? argv[at + 1] : 'dev';
  if (!['dev', 'synthetic-test'].includes(protocol)) throw new Error('Use --protocol synthetic-test, or nothing for the development statements.');
  const commit = gitCommit();
  const files = fingerprint();
  const model = checkClaimModel(JSON.parse(readFileSync(join(HERE, 'models', MODEL_FILE), 'utf8')));
  const started = new Date();
  if (protocol === 'dev') {
    const { items } = loadDevelopment();
    // each statement is judged by a model that did not see its case; the threshold is the one that was chosen
    const folds = foldsBySituation(items).map((fold) => ({ fold, model: trainModel(items.filter((it) => !fold.has(it.situation)), { set: model.set, threshold: model.threshold, ...model.params }) }));
    printReport(buildReport({ items, found: foundBy(items, model, (it) => folds.find((f) => f.fold.has(it.situation)).model), protocol: 'development statements (the rules were tuned on them)', commit, started }));
    return;
  }
  mkdirSync(RESULTS_DIR, { recursive: true });
  const refusal = testRefusal({ files, commit, existing: readdirSync(RESULTS_DIR).filter((f) => f.startsWith(TEST_PREFIX)) });
  if (refusal) throw new Error(`Refused: ${refusal}`);
  const items = testItems();
  const report = buildReport({ items, found: foundBy(items, model), protocol: 'synthetic-test (written down before, one run)', commit, started, files });
  const file = join(RESULTS_DIR, `${TEST_PREFIX}${report.date}-${commit.slice(0, 8)}.json`);
  writeFileSync(file, toJson(report));
  printReport(report);
  console.log(`written: ${file.replace(process.cwd(), '.')}, git ${commit.slice(0, 8)}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (err) { console.error(err.message); process.exit(1); }
}
