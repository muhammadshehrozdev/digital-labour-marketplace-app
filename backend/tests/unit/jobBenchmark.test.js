// Module 6: the synthetic benchmark's file kind, the grouped split and the grouped folds.
// Every fixture here is built in the test with PLACEHOLDER texts
// ("synthetic test text 1", ...): no job sentence, no benchmark item.
import { describe, test, expect, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COLUMNS, loadJobDataset, parseJobCsv, datasetKind, TAGS } from '../../evaluation/job-analysis/dataset.js';
import { stratifiedSplit, assignFolds, examplesFor, isGrouped, cvAnswer, crossValidate } from '../../evaluation/job-analysis/cv.js';
import { majorityLabel } from '../../evaluation/job-analysis/systems.js';
import { train, checkModel } from '../../services/jobAnalyzer/naiveBayes.js';
import { runTraining, moduleText, BENCHMARK_BANNER } from '../../evaluation/job-analysis/train.js';
import { runEvaluation, evaluateJobs, writeJobResults, printJobReport, checkHybridNotBelowRules, BENCHMARK_WARNING } from '../../evaluation/job-analysis/evaluate.js';
import { SKILLS } from '../../config/skillTaxonomy.js';
import { runSplit, checkBenchmarkOutDir, DATA_DIR, REPO_ROOT } from '../../evaluation/job-analysis/split.js';
import { fixtureRows, benchmarkCsv, HEADER, line } from '../helpers/benchmarkFixture.js';

const DIR = join(process.cwd(), 'evaluation', 'job-analysis');
const ALL = join(DIR, 'dataset.synthetic.all.csv');
const hash = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const tmp = (p) => mkdtempSync(join(tmpdir(), p));
const writeFile = (name, content) => {
  const path = join(tmp('dlm-bench-'), name);
  writeFileSync(path, content);
  return path;
};

describe('B2: the three kinds of file', () => {
  test('real, synthetic (8A) and benchmark; a benchmark is also synthetic; a byte-order mark is allowed', () => {
    const rows = fixtureRows();
    expect(loadJobDataset(ALL)).toMatchObject({ kind: 'synthetic', synthetic: true });
    const bench = loadJobDataset(writeFile('job-benchmark-v1.csv', `﻿${benchmarkCsv(rows)}`));
    expect(bench).toMatchObject({ kind: 'benchmark', synthetic: true });
    expect(bench.items[0]).toMatchObject({ id: 'j-0001', situation: 's-001', tags: [] });
    const realRows = rows.map((r) => ({ ...r, source: 'form', situation: '' }));
    const real = loadJobDataset(writeFile('gold.csv', `${HEADER}\n${realRows.map(line).join('\n')}\n`));
    expect(real).toMatchObject({ kind: 'real', synthetic: false });
    expect(real.items[0]).toMatchObject({ situation: null, tags: [] });
    // only the FIRST line marks a benchmark, and only with the exact prefix
    expect(datasetKind('x.csv', `# a comment\n${benchmarkCsv(rows)}`)).toBe('real');
    expect(datasetKind('x.csv', '# SYNTHETIC — 8A style\n')).toBe('synthetic');
    expect(datasetKind('x.csv', '# SYNTHETIC BENCHMARK — y\n')).toBe('benchmark');
  });

  test('situation and tags are read when the columns exist', () => {
    const rows = fixtureRows({ cell: (b) => (b.id === 'j-0002' ? { tags: 'short;misspelling' } : {}) });
    const { items } = parseJobCsv(benchmarkCsv(rows));
    expect(items[1].tags).toEqual(['short', 'misspelling']);
    expect(items.map((i) => i.situation).slice(0, 5)).toEqual(['s-001', 's-001', 's-001', 's-001', 's-002']);
    expect(TAGS).toEqual(['two_trades', 'two_cities', 'negation', 'vague', 'not_our_trade', 'misspelling', 'short', 'long', 'budget_range']);
  });

  test.each([
    ['a bad situation id', { situation: 's-1' }, /Item j-0001: situation must look like s-001/],
    ['a bad situation id (letters)', { situation: 'sit-001' }, /Item j-0001: situation must look like s-001/],
    ['an unknown tag', { tags: 'short;tricky' }, /Item j-0001: unknown tag "tricky"/],
    ['a tag written twice', { tags: 'short;short' }, /Item j-0001: the tag "short" is written twice/],
    ['a benchmark row without a situation', { situation: '' }, /Item j-0001: a benchmark row needs a situation/],
  ])('refused: %s', (_name, change, error) => {
    const rows = fixtureRows({ cell: (b) => (b.id === 'j-0001' ? change : {}) });
    expect(() => parseJobCsv(benchmarkCsv(rows))).toThrow(error);
  });

  test('refused: the source "synthetic" in a real file (with the id); allowed in a synthetic or benchmark file', () => {
    const rows = fixtureRows().map((r) => ({ ...r, situation: '' }));
    const body = `${HEADER}\n${rows.map(line).join('\n')}\n`;
    expect(() => loadJobDataset(writeFile('gold.csv', body))).toThrow(/Item j-0001: source "synthetic" is only allowed in a synthetic or benchmark file/);
    expect(loadJobDataset(writeFile('gold.synthetic.csv', body)).kind).toBe('synthetic');
    expect(loadJobDataset(writeFile('marked.csv', `# SYNTHETIC — 8A style\n${body}`)).kind).toBe('synthetic');
  });

  test('refused: a benchmark without the two columns; a file where only some rows have a situation', () => {
    const rows = fixtureRows();
    const noColumns = `# SYNTHETIC BENCHMARK — x\n${COLUMNS.join(',')}\n${rows.map((r) => COLUMNS.map((c) => r[c]).join(',')).join('\n')}\n`;
    expect(() => parseJobCsv(noColumns)).toThrow(/A benchmark file needs the columns situation and tags/);
    const mixed = rows.map((r) => (r.id === 'j-0005' ? { ...r, situation: '' } : r));
    expect(() => parseJobCsv(`# SYNTHETIC — x\n${HEADER}\n${mixed.map(line).join('\n')}\n`)).toThrow(/Item j-0005: situation is empty; fill it on every row or on none/);
  });
});

describe('the grouped split', () => {
  const rows = fixtureRows(); // 3 classes x 5 situations x 4 items
  const items = parseJobCsv(benchmarkCsv(rows)).items;

  test('the exact development and test situations of the fixture', () => {
    // How: one mulberry32 generator, seed 20261124; its first draws are 0.1839 0.9645 0.6338 0.9140 | 0.8319 0.7388
    // 0.2393 0.6524 | 0.5030 0.7888 0.0722 0.8768. Fisher-Yates over the 5 situations of each stratum (taxonomy order,
    // then none), i = 4..1, j = floor(r * (i + 1)):
    //   electrical_solar  [1 2 3 4 5]: j = 0, 3, 1, 1 -> [5 3 2 4 1]  -> dev s-005, s-003 (round(0.4 * 5) = 2)
    //   plumbing_sanitary [6 7 8 9 10]: j = 4, 2, 0, 1 -> [9 7 6 8 10] -> dev s-009, s-007
    //   none              [11 .. 15]: j = 2, 3, 0, 1 -> [15 12 11 14 13] -> dev s-015, s-012
    const split = stratifiedSplit(items);
    expect(split.groupedBy).toBe('situation');
    expect(split.devSituations).toEqual(['s-003', 's-005', 's-007', 's-009', 's-012', 's-015']);
    expect(split.testSituations).toEqual(['s-001', 's-002', 's-004', 's-006', 's-008', 's-010', 's-011', 's-013', 's-014']);
    expect(split.dev).toEqual(items.filter((it) => split.devSituations.includes(it.situation)).map((it) => it.id));
    expect(split.dev.slice(0, 4)).toEqual(['j-0009', 'j-0010', 'j-0011', 'j-0012']); // s-003, in id order
    expect(split.strata.electrical_solar).toEqual({ items: 20, dev: 8, test: 12, situations: 5, devSituations: 2, testSituations: 3 });
  });

  test('no situation on both sides; round(0.4 * n) situations of each stratum to development', () => {
    const big = parseJobCsv(benchmarkCsv(fixtureRows({ classes: ['electrical_solar', 'none', 'moving_loading'], perClass: 7 }))).items;
    const split = stratifiedSplit(big);
    const side = new Map();
    for (const it of big) {
      const s = split.dev.includes(it.id) ? 'dev' : 'test';
      expect(side.get(it.situation) ?? s).toBe(s);
      side.set(it.situation, s);
    }
    for (const s of Object.values(split.strata)) expect(s.devSituations).toBe(Math.round(0.4 * s.situations));
    expect(split.dev.length + split.test.length).toBe(big.length);
  });

  test('determinism: the same input gives the same split, and any row order of the same file gives the same record', () => {
    const date = new Date('2026-11-26T00:00:00Z');
    const a = runSplit({ file: writeFile('job-benchmark-v1.csv', benchmarkCsv(rows)), outDir: tmp('out-'), resultsDir: tmp('res-'), date });
    const again = runSplit({ file: writeFile('job-benchmark-v1.csv', benchmarkCsv(rows)), outDir: tmp('out-'), resultsDir: tmp('res-'), date });
    expect(again.record).toEqual(a.record);
    const rand = (() => { let x = 7; return () => { x = (x * 48271) % 2147483647; return x / 2147483647; }; })();
    const shuffled = [...rows].sort(() => rand() - 0.5);
    expect(shuffled.map((r) => r.id)).not.toEqual(rows.map((r) => r.id));
    const b = runSplit({ file: writeFile('job-benchmark-v1.csv', benchmarkCsv(shuffled)), outDir: tmp('out-'), resultsDir: tmp('res-'), date });
    const withoutInputHash = (r) => ({ ...r, input: { ...r.input, sha256: null } });
    expect(withoutInputHash(b.record)).toEqual(withoutInputHash(a.record)); // the dev and test FILES are identical too
    expect(readFileSync(b.devPath, 'utf8')).toBe(readFileSync(a.devPath, 'utf8'));
  });

  test('one situation with two categories stops the split with an error', () => {
    const bad = parseJobCsv(benchmarkCsv(fixtureRows({ cell: (b) => (b.id === 'j-0003' ? { gold_category: 'none' } : {}) }))).items;
    expect(() => stratifiedSplit(bad)).toThrow(/Situation s-001: its items have two different gold_category \("electrical_solar" and "none"\)/);
  });

  test('a benchmark split writes dev.benchmark.csv / test.benchmark.csv and a BENCHMARK-split record (ids and hashes only)', () => {
    const res = tmp('res-');
    const r = runSplit({ file: writeFile('job-benchmark-v1.csv', benchmarkCsv(rows)), outDir: tmp('out-'), resultsDir: res });
    expect(r.recordPath).toMatch(/[\\/]BENCHMARK-split-\d{4}-\d{2}-\d{2}-[0-9a-f]{8}\.json$/);
    expect(r.devPath).toMatch(/dev\.benchmark\.csv$/);
    expect(r.testPath).toMatch(/test\.benchmark\.csv$/);
    expect(r.record).toMatchObject({ synthetic: true, benchmark: true, groupedBy: 'situation', warning: expect.stringMatching(/^SYNTHETIC BENCHMARK/) });
    expect(r.record.dev.situations).toEqual(['s-003', 's-005', 's-007', 's-009', 's-012', 's-015']);
    expect(loadJobDataset(r.testPath).kind).toBe('benchmark'); // the first line goes with the files
    expect(JSON.stringify(r.record)).not.toMatch(/synthetic test text/);
  });

  test('the output folder: outside the project or inside the ignored data folder; anywhere else in the project is refused', () => {
    const file = writeFile('job-benchmark-v1.csv', benchmarkCsv(rows));
    expect(() => runSplit({ file, outDir: join(REPO_ROOT, 'backend', 'evaluation', 'job-analysis', 'results'), resultsDir: tmp('res-') })).toThrow(/outside the project folder or into backend\/evaluation\/job-analysis\/data/);
    expect(() => checkBenchmarkOutDir(join(REPO_ROOT, 'docs'))).toThrow(/inside the project/);
    expect(() => checkBenchmarkOutDir(join(DATA_DIR, 'check'))).not.toThrow();
    expect(() => checkBenchmarkOutDir(tmp('out-'))).not.toThrow();
  });

  test('.gitignore ignores SYNTHETIC-* records but not BENCHMARK-* records', () => {
    const ignored = (p) => spawnSync('git', ['check-ignore', '-q', p], { cwd: REPO_ROOT }).status === 0;
    expect(ignored('backend/evaluation/job-analysis/results/SYNTHETIC-split-2026-11-26-00000000.json')).toBe(true);
    expect(ignored('backend/evaluation/job-analysis/results/BENCHMARK-split-2026-11-26-00000000.json')).toBe(false);
    expect(ignored('backend/evaluation/job-analysis/results/BENCHMARK-2026-11-26-00000000.json')).toBe(false);
    expect(ignored('backend/evaluation/job-analysis/data/check/check-key.csv')).toBe(true);
    expect(execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: REPO_ROOT, encoding: 'utf8' }).trim()).toBe(REPO_ROOT);
  });
});

describe('the grouped folds', () => {
  const items = parseJobCsv(benchmarkCsv(fixtureRows({ classes: ['electrical_solar', 'plumbing_sanitary', 'moving_loading'], perClass: 6 }))).items;
  const examples = examplesFor(items, 'category');

  test('a situation never sits in two folds; whole situations are dealt round-robin', () => {
    expect(examples[0]).toMatchObject({ situation: 's-001' });
    const f = assignFolds(examples, { label: 'category' });
    const foldOfSituation = new Map();
    for (const e of examples) {
      expect(foldOfSituation.get(e.situation) ?? f.get(e.id)).toBe(f.get(e.id));
      foldOfSituation.set(e.situation, f.get(e.id));
    }
    const perFold = [0, 1, 2, 3, 4].map((k) => [...foldOfSituation.values()].filter((v) => v === k).length);
    expect(perFold.reduce((a, b) => a + b, 0)).toBe(18);
    expect(Math.max(...perFold) - Math.min(...perFold)).toBeLessThanOrEqual(1); // 18 situations -> 4, 4, 4, 3, 3
  });

  test('determinism: same input, same folds; the row order does not matter', () => {
    const f = assignFolds(examples, { label: 'category' });
    expect(assignFolds(examples, { label: 'category' })).toEqual(f);
    const reversed = assignFolds([...examples].reverse(), { label: 'category' });
    expect(Object.fromEntries(reversed)).toEqual(Object.fromEntries(f));
  });

  test('a situation whose examples have two labels is an error; a mix with and without situations too', () => {
    const bad = examples.map((e) => (e.id === 'j-0002' ? { ...e, label: 'plumbing_sanitary' } : e));
    expect(() => assignFolds(bad, { label: 'category' })).toThrow(/Situation s-001: its items have two different labels/);
    expect(() => isGrouped([{ id: 'a', situation: 's-001' }, { id: 'b' }])).toThrow(/Item b has no situation/);
    expect(isGrouped([{ id: 'a' }])).toBe(false);
  });
});

describe('without situations everything is byte-identical (stored hashes)', () => {
  const { items } = loadJobDataset(ALL);
  test('the split, the task-type folds and the folds of the trade items', () => {
    expect(hash(stratifiedSplit(items))).toBe('bc6dbecafc3798793ef53781a673eb29364bdde74e7d9d02a183081156ac45ed');
    expect(hash([...assignFolds(examplesFor(items, 'task_type'), { label: 'task_type' })])).toBe('a7df1215b70344df73564b3d5f0c6d7ce0402f36e7e306a3ad534faad9f2a75b');
    const trades = examplesFor(items, 'category').filter((e) => e.label !== 'none');
    expect(hash([...assignFolds(trades, { label: 'category' })])).toBe('c3666110dbdb6638120b400c3fd77e001dfc52dfb9542cdf7468998748017fd2');
  });
  test('the split record of the 8A synthetic file', () => {
    const d = tmp('pin-');
    const r = runSplit({ file: ALL, outDir: d, resultsDir: d, date: new Date('2026-11-26T00:00:00Z') });
    expect(hash(r.record)).toBe('906171f70b96d486dcc08cfafadd271854dedc1c00e54dc82bf95c16738e3f7c');
    expect(r.record.groupedBy).toBeUndefined();
  });
});

describe('D1: the class none in the cross-validation and in the majority baseline', () => {
  test('a "no trade" answer counts as the class none when the examples hold it; otherwise it stays "no answer"', () => {
    const withNone = [{ id: 'a', label: 'none' }, { id: 'b', label: 'electrical_solar' }];
    expect(cvAnswer(withNone, 'category')(null)).toBe('none');
    expect(cvAnswer(withNone.slice(1), 'category')(null)).toBeNull();
    expect(cvAnswer(withNone, 'task_type')(null)).toBeNull();
    expect(cvAnswer(withNone, 'category')('electrical_solar')).toBe('electrical_solar');
  });

  test('a correct "no trade" is scored as right in the folds (placeholder texts)', () => {
    const ex = [0, 1, 2, 3, 4].flatMap((i) => [{ id: `n${i}`, text: 'alpha alpha', label: 'none' }, { id: `e${i}`, text: 'beta beta', label: 'electrical_solar' }]);
    const cv = crossValidate(ex, { label: 'category' });
    expect(cv.rows.every((r) => r.meanMacroF1 === 1)).toBe(true); // without the rule the class none would score 0
  });

  test('the majority baseline is the most frequent trade, never none', () => {
    const m = train([{ text: 'a', label: 'none' }, { text: 'b', label: 'none' }, { text: 'c', label: 'none' }, { text: 'd', label: 'plumbing_sanitary' }], { minDf: 1 });
    expect(m.labels).toEqual(['plumbing_sanitary', 'none']);
    expect(majorityLabel(m)).toBe('plumbing_sanitary');
  });
});

// A benchmark-shaped fixture the analyzers can read: a trade's text starts with one strong term of the taxonomy (so the
// rules find it), then placeholder words; a "none" text has placeholder words only. Built by code, never hand-written.
const termOf = (category) => SKILLS.find((sk) => sk.category === category).strong[0];
const evalRows = () => fixtureRows({
  classes: ['electrical_solar', 'plumbing_sanitary', 'none'],
  perClass: 10,
  cell: (b) => {
    const n = Number(b.id.slice(2));
    const words = `synthetic test text ${n % 7} placeholder`;
    return {
      text: b.gold_category === 'none' ? words : n % 5 === 0 ? `placeholder ${words}` : `${termOf(b.gold_category)} ${words}`,
      tags: b.script === 'english' ? 'short' : b.script === 'mixed' ? 'misspelling' : '',
    };
  },
});

describe('E1 / E2: training and evaluation on a benchmark (a placeholder fixture; the scripts work, no result)', () => {
  const dir = tmp('dlm-bench-eval-');
  const all = join(dir, 'job-benchmark-v1.csv');
  writeFileSync(all, benchmarkCsv(evalRows()));
  const { devPath, testPath } = runSplit({ file: all, outDir: dir, resultsDir: dir });
  const out = join(dir, 'model.json');
  const trained = runTraining({ file: devPath, params: { minDf: 2 }, out });

  test('jobs:train: trainedOn.benchmark, the class none, the benchmark banner; only dev.benchmark.csv may be trained on', () => {
    expect(trained.model.trainedOn).toMatchObject({ file: 'dev.benchmark.csv', synthetic: true, benchmark: true });
    expect(trained.report.benchmark).toBe(true);
    expect(trained.model.labels).toEqual(['electrical_solar', 'plumbing_sanitary', 'none']);
    expect(checkModel(JSON.parse(readFileSync(out, 'utf8'))).trainedOn.benchmark).toBe(true);
    expect(moduleText(trained.model)).toMatch(/benchmark: true \(the development file of the synthetic benchmark\)/);
    expect(() => runTraining({ file: testPath })).toThrow(/trained only on its development file \(dev\.benchmark\.csv/);
    expect(() => runTraining({ file: all })).toThrow(/not on job-benchmark-v1\.csv/);
    const cli = spawnSync(process.execPath, ['evaluation/job-analysis/train.js', '--file', devPath, '--min-df', '2'], { encoding: 'utf8' });
    expect(cli.status).toBe(0);
    expect(cli.stdout).toContain(BENCHMARK_BANNER);
    expect(cli.stdout).not.toMatch(/Never report/);
    expect(BENCHMARK_BANNER).toBe('SYNTHETIC BENCHMARK: this model is trained on the development file of a synthetic dataset prepared for this project.');
  });

  test('the 8A synthetic files keep the old banner and an unmarked trainedOn', () => {
    const d = tmp('dlm-8a-');
    const r = runSplit({ file: ALL, outDir: d, resultsDir: d });
    const m = runTraining({ file: r.devPath, params: { minDf: 2 } }).model;
    expect(m.trainedOn).toEqual({ file: 'dev.synthetic.csv', sha256: expect.any(String), items: expect.any(Number), synthetic: true });
    const cli = spawnSync(process.execPath, ['evaluation/job-analysis/train.js', '--file', r.devPath, '--min-df', '2'], { encoding: 'utf8' });
    expect(cli.stdout).toContain('SYNTHETIC DATA: this model and these numbers only test the script. Never report them.');
  });

  test('evaluate:jobs on a benchmark: warning, live method decided in advance, the original rule, claims, per tag, ids only', () => {
    const report = runEvaluation({ file: testPath, modelPath: out });
    expect(report).toMatchObject({ synthetic: true, benchmark: true, warning: BENCHMARK_WARNING });
    expect(BENCHMARK_WARNING).toBe('SYNTHETIC BENCHMARK: report these numbers only as synthetic-benchmark results, never as accuracy on real users.');
    expect(report.dataset.situations).toBe(18);
    const live = report.category.liveDecision;
    expect(live).toMatchObject({ method: 'hybrid', decidedInAdvance: 'Protocol changes 6' });
    expect(['rules', 'nb', 'hybrid', null]).toContain(live.originalRule.method);
    expect(live.originalRule.reason).toEqual(expect.any(String));
    expect(report.category.claims.every((c) => c.startsWith('Synthetic benchmark: '))).toBe(true);
    const sys = report.category.systems;
    expect(sys.hybrid.accuracy).toBeGreaterThanOrEqual(sys.rules.accuracy);
    expect(Object.keys(sys.rules.byTag).sort()).toEqual(['misspelling', 'short']);
    expect(sys.rules.byTag.short).toMatchObject({ items: 12, bootstrap95MacroF1: expect.any(Object) });
    expect(report.category.abstentionOnNoneByTag.nb.short).toMatchObject({ items: 6 });
    expect(report.predictions[0]).toMatchObject({ situation: expect.stringMatching(/^s-\d{3}$/), tags: expect.any(Array) });
    const json = JSON.stringify(report);
    expect(json).not.toMatch(/synthetic test text/);
    const saved = writeJobResults(report, dir);
    expect(saved).toMatch(/[\\/]BENCHMARK-\d{4}-\d{2}-\d{2}-[0-9a-f]{8}\.json$/);
  });

  test('review B15: a benchmark is evaluated only on test.benchmark.csv and only with a benchmark model', () => {
    expect(() => runEvaluation({ file: devPath, modelPath: out })).toThrow(/evaluated only on its test file \(test\.benchmark\.csv/);
    const plain = join(dir, 'plain.json');
    writeFileSync(plain, JSON.stringify(train([{ text: 'alpha', label: 'none' }, { text: 'beta', label: 'electrical_solar' }], { minDf: 1, trainedOn: { file: 'dev.synthetic.csv', synthetic: true } })));
    expect(() => runEvaluation({ file: testPath, modelPath: plain })).toThrow(/only with a model trained on its development file/);
  });

  test('the printed report: the two live-method lines and the warning', () => {
    const lines = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((...a) => lines.push(a.join(' ')));
    try {
      printJobReport(runEvaluation({ file: testPath, modelPath: out }));
    } finally {
      spy.mockRestore();
    }
    const text = lines.join('\n');
    expect(text).toContain('*** SYNTHETIC BENCHMARK: report these numbers only as synthetic-benchmark results, never as accuracy on real users. ***');
    expect(text).toContain('Live method (decided in advance, Protocol changes 6): hybrid');
    expect(text).toMatch(/The original step-7 rule would choose: (rules|nb|hybrid|n\/a) \(/);
    expect(text).toMatch(/Trade accuracy per tag/);
  });

  test('real and 8A synthetic reports keep their old form (no benchmark keys, the old decision, no prefix)', () => {
    const d = tmp('dlm-8a-');
    const r = runSplit({ file: ALL, outDir: d, resultsDir: d });
    runTraining({ file: r.devPath, params: { minDf: 2 }, out: join(d, 'm.json') });
    const report = runEvaluation({ file: r.testPath, modelPath: join(d, 'm.json') });
    expect(report.benchmark).toBeUndefined();
    expect(report.warning).toMatch(/^SYNTHETIC DATA/);
    expect(report.category.liveDecision.decidedInAdvance).toBeUndefined();
    expect(report.category.claims.some((c) => c.startsWith('Synthetic benchmark'))).toBe(false);
    expect(report.category.systems.rules.byTag).toBeUndefined();
    expect(report.category.abstentionOnNoneByTag).toBeUndefined();
    expect(Object.keys(report.predictions[0])).toEqual(['id', 'script', 'prompt', 'gold', 'systems', 'taskTypeNb']);
    expect(Object.keys(report.dataset)).toEqual(['file', 'sha256', 'items', 'itemsWithCategory', 'itemsNone']);
    expect(writeJobResults(report, d)).toMatch(/[\\/]SYNTHETIC-\d{4}/);
    const real = writeJobResults({ ...report, synthetic: false }, d);
    expect(real.split(/[\\/]/).pop()).toMatch(/^\d{4}-\d{2}-\d{2}-[0-9a-f]{8}\.json$/);
  });

  test('the guard: the hybrid below the rules on trade items is a bug and stops the run', () => {
    expect(() => checkHybridNotBelowRules({ rules: 0.8, nb: 0.5, hybrid: 0.79 })).toThrow('bug: the hybrid can never be below the rules on items with a trade (Protocol changes 6 f)');
    expect(() => checkHybridNotBelowRules({ rules: 0.8, nb: 0.5, hybrid: 0.8 })).not.toThrow();
    expect(() => checkHybridNotBelowRules({ rules: 0.8, nb: null, hybrid: null })).not.toThrow();
    expect(() => checkHybridNotBelowRules({ rules: 0.1 + 0.2, hybrid: 0.3 })).not.toThrow(); // floating-point noise only
    const d = evaluateJobs({ items: [], file: 'x', sha256: 'y', synthetic: true, kind: 'benchmark' }, { model: trained.model });
    expect(d.category.liveDecision).toMatchObject({ method: 'hybrid', originalRule: { method: null } });
  });

  test('npm run jobs:try with a benchmark model says so', () => {
    const tryOut = execFileSync(process.execPath, ['scripts/jobsTry.js', 'synthetic test text 1', '--model', out, '--now', '2026-11-24T10:00:00+05:00'], { encoding: 'utf8' });
    expect(tryOut).toContain('development file of the SYNTHETIC BENCHMARK');
    expect(tryOut).not.toContain('it only shows that the code works');
  });
});
