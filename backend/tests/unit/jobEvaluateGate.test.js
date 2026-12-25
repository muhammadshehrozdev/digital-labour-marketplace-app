// Module 6: the one exploratory run of the reject option. Small fixtures
// with placeholder texts and made-up words (the word lists know none of qorb, zint, haal…); never a benchmark item and
// never the real test file.
import { describe, test, expect } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { benchmarkCsv, fixtureRows } from '../helpers/benchmarkFixture.js';
import { train } from '../../services/jobAnalyzer/naiveBayes.js';
import { loadJobDataset } from '../../evaluation/job-analysis/dataset.js';
import { CHECK_KINDS, CHECK_SCRIPTS, CHECK_SET_MARK, loadCheckSet } from '../../evaluation/job-analysis/checkSet.js';
import { mcnemar, wilson } from '../../evaluation/job-analysis/metrics.js';
import {
  EXPLORATORY_WARNING, GATE_METHODS, gateEvaluation, runEvaluateGate, writeExploratoryResults,
} from '../../evaluation/job-analysis/evaluateGate.js';

// The model: "qorb" and "zint" only in electrical texts, "hello" and "haal" only in "none" texts.
// alpha 1, ngram 1: evidence(qorb) = ln((2+1)/(4+4)) - ln((0+1)/(4+4)) = ln 3 = 1.0986.
const MODEL = train([
  { text: 'qorb zint', label: 'electrical_solar' }, { text: 'qorb zint', label: 'electrical_solar' },
  { text: 'hello haal', label: 'none' }, { text: 'hello haal', label: 'none' },
], { alpha: 1, ngram: 1, minDf: 1, trainedOn: { file: 'dev.benchmark.csv', sha256: 'd'.repeat(64), benchmark: true } });

// Test file: 20 electrical items (made-up words: only the classifier finds them), 20 plumbing items (the word lists
// find them) and 20 "none" items ("qorb" alone: the plain hybrid gives electrical).
const TEXT = { electrical_solar: 'qorb zint karna', plumbing_sanitary: 'nalka tapak raha hai', none: 'qorb' };
const TEST_ROWS = fixtureRows({ classes: ['electrical_solar', 'plumbing_sanitary', 'none'], perClass: 5, cell: (b) => ({ text: TEXT[b.gold_category] }) });

// Check set (200): other_service "nalka leak <n>" (the word lists give plumbing), gibberish "qorb <n>" (the plain
// hybrid gives electrical), every other kind "hello haal <n>" (no trade).
function checkCsv({ mark = `${CHECK_SET_MARK} — fixture` } = {}) {
  const rows = [];
  let n = 0;
  for (const script of CHECK_SCRIPTS) {
    for (const kind of CHECK_KINDS) {
      for (let k = 0; k < 10; k += 1) {
        n += 1;
        const text = kind === 'other_service' ? `nalka leak ${n}` : kind === 'gibberish' ? `qorb ${n}` : `hello haal ${n}`;
        rows.push(`ic-${String(n).padStart(3, '0')},${script},${kind},${text}`);
      }
    }
  }
  return `${mark}\nid,script,kind,text\n${rows.join('\n')}\n`;
}

function files({ testName = 'test.benchmark.csv', mark } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dlm-egate-'));
  const testFile = join(dir, testName);
  const checkFile = join(dir, 'irrelevant-check-v1.csv');
  writeFileSync(testFile, benchmarkCsv(TEST_ROWS));
  writeFileSync(checkFile, checkCsv({ mark }));
  return { dir, testFile, checkFile, outDir: join(dir, 'results') };
}

const CLEAN = { commit: '0123456789abcdef0123456789abcdef01234567', dirty: false };
const run = (f, extra = {}) => runEvaluateGate({
  testFile: f.testFile, checkFile: f.checkFile, model: MODEL, minEvidence: 100, expectTestSha256: null, expectDevSha256: null, outDir: f.outDir, git: CLEAN, ...extra,
});

describe('the numbers, at a δ that rejects every classifier suggestion', () => {
  const f = files();
  const testItems = loadJobDataset(f.testFile).items;
  const report = run(f);

  test('methods rules, hybrid, hybrid_gated; the warning; δ, the model and the files', () => {
    expect(GATE_METHODS).toEqual(['rules', 'hybrid', 'hybrid_gated']);
    expect(EXPLORATORY_WARNING).toBe('exploratory, after the confirmatory test; synthetic results only');
    expect(report).toMatchObject({
      synthetic: true, exploratory: true, warning: EXPLORATORY_WARNING, protocol: 'Protocol changes 7 e', minEvidence: 100,
      gitCommit: CLEAN.commit, testFile: { file: 'test.benchmark.csv', items: 60, itemsWithTrade: 40, itemsNone: 20 },
      checkSet: { file: 'irrelevant-check-v1.csv', items: 200, synthetic: true },
    });
  });

  test('test file: accuracy, coverage, selective accuracy and trades on "none", each with its Wilson 95% interval', () => {
    const t = report.test;
    expect(t.rules).toMatchObject({ items: 40, correct: 20, answered: 20, accuracy: 0.5, coverage: 0.5, selectiveAccuracy: 1 });
    expect(t.hybrid).toMatchObject({ correct: 40, answered: 40, accuracy: 1, coverage: 1, selectiveAccuracy: 1 });
    expect(t.hybrid_gated).toMatchObject({ correct: 20, answered: 20, accuracy: 0.5 });
    expect(t.rules.wilson95).toEqual(wilson(20, 40));
    expect(t.rules.coverageWilson95).toEqual(wilson(20, 40));
    expect(t.rules.selectiveWilson95).toEqual(wilson(20, 20));
    expect(t.hybrid.noneGivenTrade).toEqual({ items: 20, withTrade: 20, share: 1, wilson95: wilson(20, 20) });
    expect(t.hybrid_gated.noneGivenTrade).toMatchObject({ withTrade: 0, share: 0 });
    expect(t.rules.noneGivenTrade.withTrade).toBe(0);
  });

  test('McNemar exact for hybrid vs hybrid_gated on the items with a trade, marked exploratory', () => {
    expect(report.mcnemar).toMatchObject({ a: 'hybrid', b: 'hybrid_gated', ...mcnemar(20, 0) });
    expect(report.mcnemar.note).toMatch(/exploratory/);
    expect(report.mcnemar.note).toMatch(/no Holm/);
  });

  test('check set: the share given any trade, per method, per script and per kind, with Wilson intervals', () => {
    const c = report.checkSet.methods;
    expect(c.rules.any).toEqual({ items: 200, withTrade: 40, share: 0.2, wilson95: wilson(40, 200) });
    expect(c.hybrid.any.withTrade).toBe(80);
    expect(c.hybrid_gated.any.withTrade).toBe(40);
    expect(c.hybrid.byKind.gibberish).toMatchObject({ items: 40, withTrade: 40 });
    expect(c.hybrid_gated.byKind.gibberish).toMatchObject({ items: 40, withTrade: 0 });
    expect(c.hybrid_gated.byKind.other_service).toMatchObject({ items: 40, withTrade: 40 });
    expect(c.hybrid.byScript.urdu).toEqual({ items: 50, withTrade: 20, share: 0.4, wilson95: wilson(20, 50) });
    expect(Object.keys(c.rules.byScript)).toEqual(CHECK_SCRIPTS);
    expect(Object.keys(c.rules.byKind)).toEqual(CHECK_KINDS);
  });

  test('check set: example texts that still get a trade, per method (at most 10, in id order; every id kept)', () => {
    const c = report.checkSet.methods;
    expect(c.hybrid_gated.examples).toHaveLength(10);
    expect(c.hybrid_gated.examples[0]).toEqual({ id: 'ic-031', script: 'english', kind: 'other_service', text: 'nalka leak 31', trade: 'plumbing_sanitary' });
    expect(c.hybrid_gated.withTradeIds).toHaveLength(40);
    // ic-041 … ic-050: English gibberish "qorb <n>": a trade from the plain hybrid, none from the gated one
    expect(c.hybrid.withTradeIds).toContain('ic-041');
    expect(c.hybrid_gated.withTradeIds).not.toContain('ic-041');
  });

  test('the report holds no text of the test file (counts only); the check set\'s texts are its own examples', () => {
    const json = JSON.stringify(report);
    for (const t of new Set(testItems.map((it) => it.text))) expect(json).not.toContain(`"${t}"`);
  });

  test('pure: gateEvaluation gives the same numbers again', () => {
    const again = gateEvaluation({ testItems, checkItems: loadCheckSet(f.checkFile).items, model: MODEL, minEvidence: 100 });
    expect(again.test).toEqual(report.test);
    expect(again.checkSet).toEqual(report.checkSet.methods);
    expect(again.mcnemar).toEqual(report.mcnemar);
  });

  test('written once as EXPLORATORY-GATE-<date>-<sha8>.json', () => {
    const path = writeExploratoryResults(report, f.outDir);
    expect(path).toMatch(/EXPLORATORY-GATE-\d{4}-\d{2}-\d{2}-01234567\.json$/);
    expect(JSON.parse(readFileSync(path, 'utf8')).warning).toBe(EXPLORATORY_WARNING);
    expect(() => run(f)).toThrow('runs once');
    expect(readdirSync(f.outDir)).toHaveLength(1);
  });
});

describe('at a small δ the strong classifier words are kept', () => {
  test('δ 1: hybrid_gated = hybrid (evidence of qorb is ln 3)', () => {
    const r = run(files(), { minEvidence: 1 });
    expect(r.test.hybrid_gated).toEqual(r.test.hybrid);
    expect(r.mcnemar).toMatchObject({ b: 0, c: 0 });
  });
});

describe('it refuses', () => {
  test('any file except the test file of the split', () => {
    expect(() => run(files({ testName: 'dev.benchmark.csv' }))).toThrow('only on the test file');
    expect(() => run(files(), { expectTestSha256: 'a'.repeat(64) })).toThrow('not the test file of the split');
  });

  test('a model that was not trained on the split\'s development file', () => {
    expect(() => run(files(), { expectDevSha256: 'e'.repeat(64) })).toThrow('development file');
  });

  test('a commit with uncommitted changes, or no commit', () => {
    expect(() => run(files(), { git: { commit: CLEAN.commit, dirty: true } })).toThrow('clean commit');
    expect(() => run(files(), { git: { commit: null, dirty: null } })).toThrow('clean commit');
  });

  test('no δ, and a check set without its first-line mark', () => {
    expect(() => run(files(), { minEvidence: null })).toThrow('δ');
    expect(() => run(files({ mark: '# check set' }))).toThrow('SYNTHETIC CHECK SET');
  });
});
