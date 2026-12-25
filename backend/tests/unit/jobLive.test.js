// Module 6: the hybrid is live with the model trained on the development file of the synthetic
// benchmark. Every text here is MADE UP for the test (never a benchmark
// item); the tests check behaviour, not accuracy.
// The live method is hybrid_gated, the hybrid with the
// classifier's reject option (δ = NB_MIN_EVIDENCE, chosen on the development file).
import { describe, test, expect, vi } from 'vitest';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import LIVE_MODEL_FILE from '../../config/jobModel.generated.js';
import * as CONFIG from '../../config/jobAnalyzer.js';
import { chooseLiveAnalyzer, analyzeLive, liveAnalyzer, trainedOnSummary } from '../../services/jobAnalyzer/live.js';
import { analyzeJob } from '../../services/jobAnalyzer/index.js';
import { checkModelForDisk, predict, predictDetailed, train } from '../../services/jobAnalyzer/naiveBayes.js';

const NOW = new Date('2026-11-24T05:00:00.000Z');
const BACKEND = process.cwd();
const evaluated = JSON.parse(readFileSync(join(BACKEND, 'evaluation', 'job-analysis', 'models', 'category.json'), 'utf8'));
const result = JSON.parse(readFileSync(join(BACKEND, 'evaluation', 'job-analysis', 'results', 'BENCHMARK-2026-12-03-4721b39e.json'), 'utf8'));
const rulesOf = (text) => analyzeJob(text, { now: NOW, method: 'rules' });

describe('the switch (config/jobAnalyzer.js)', () => {
  test('the live method is hybrid_gated, with δ, the generated model and the benchmark switch on', () => {
    expect(CONFIG.LIVE_METHOD).toBe('hybrid_gated');
    expect(CONFIG.NB_MIN_EVIDENCE).toBe(2);
    expect(CONFIG.LIVE_MODEL).toBe(LIVE_MODEL_FILE);
    expect(CONFIG.ALLOW_BENCHMARK_MODEL).toBe(true);
  });

  test('the live model is the evaluated model: the modelId of models/category.json and of the one test run', () => {
    checkModelForDisk(LIVE_MODEL_FILE);
    expect(LIVE_MODEL_FILE.modelId).toBe('a6f9922d0660');
    expect(LIVE_MODEL_FILE).toEqual(evaluated);
    expect(result.models.category.modelId).toBe(LIVE_MODEL_FILE.modelId);
    expect(result).toMatchObject({ benchmark: true, gitDirty: false, gitCommit: 'd56be0d56ffcf33b834f3717dd41178e11a6dcda' });
    expect(LIVE_MODEL_FILE.trainedOn).toMatchObject({ file: 'dev.benchmark.csv', items: 480, synthetic: true, benchmark: true });
  });

  test('the generated module is small enough to bundle (under 2 MB)', () => {
    expect(statSync(join(BACKEND, 'config', 'jobModel.generated.js')).size).toBeLessThan(2 * 1024 * 1024);
  });

  test('the names of the methods say what is true now; never "customers"', () => {
    expect(CONFIG.METHOD_NAMES).toEqual({
      rules: 'rule-based word lists',
      nb: 'naive Bayes classifier: a simple word-count model trained on example job descriptions prepared for this project',
      hybrid: 'rule-based word lists first; the naive Bayes classifier only when the word lists give no trade',
      // The classifier with its reject option
      hybrid_gated: 'rule-based word lists first; the naive Bayes classifier only when the word lists give no trade and the text has clear words for that trade',
    });
    expect(JSON.stringify(CONFIG.METHOD_NAMES)).not.toMatch(/smart|customer|learn/i);
  });
});

describe('chooseLiveAnalyzer with the real generated model', () => {
  test('in production: hybrid_gated, no fallback, no log line', () => {
    const log = vi.fn();
    expect(chooseLiveAnalyzer({ env: 'production', log })).toEqual({ method: 'hybrid_gated', model: LIVE_MODEL_FILE, fallback: null });
    expect(log).not.toHaveBeenCalled();
  });

  test('in production with the switch off it would still fall back to the rules', () => {
    const log = vi.fn();
    expect(chooseLiveAnalyzer({ env: 'production', allowBenchmark: false, log })).toEqual({ method: 'rules', model: null, fallback: 'benchmark_model_not_allowed' });
    expect(log).toHaveBeenCalledTimes(1);
  });

  test('a model trained on plain synthetic data (not the benchmark) is still refused in production', () => {
    const plain = train([{ text: 'placeholder one', label: 'ac_appliance_repair' }, { text: 'placeholder two', label: 'plumbing_sanitary' }], { minDf: 1, trainedOn: { file: 'x.synthetic.csv', synthetic: true } });
    expect(chooseLiveAnalyzer({ model: plain, env: 'production', log: vi.fn() })).toEqual({ method: 'rules', model: null, fallback: 'synthetic_model' });
  });

  test('the server here (NODE_ENV test) uses the gated hybrid with the generated model', () => {
    expect(liveAnalyzer()).toEqual({ method: 'hybrid_gated', model: LIVE_MODEL_FILE, fallback: null });
  });

  test('the gated hybrid without a δ, or with a model that has no class "none", falls back to the rules (never an error per request)', () => {
    const noNone = train([{ text: 'placeholder one', label: 'ac_appliance_repair' }, { text: 'placeholder two', label: 'plumbing_sanitary' }], { minDf: 1 });
    const log = vi.fn();
    expect(chooseLiveAnalyzer({ model: noNone, env: 'test', log })).toEqual({ method: 'rules', model: null, fallback: 'gate_not_ready' });
    expect(chooseLiveAnalyzer({ minEvidence: null, env: 'test', log })).toEqual({ method: 'rules', model: null, fallback: 'gate_not_ready' });
    expect(log).toHaveBeenCalledTimes(2);
    expect(log.mock.calls.flat().join(' ')).not.toMatch(/placeholder/);
    // the plain hybrid needs neither
    expect(chooseLiveAnalyzer({ method: 'hybrid', model: noNone, minEvidence: null, env: 'test', log: vi.fn() })).toMatchObject({ method: 'hybrid', fallback: null });
  });

  test('trainedOnSummary: what the meta response may say about the model (no file name, no hash)', () => {
    expect(trainedOnSummary(LIVE_MODEL_FILE)).toBe('synthetic_benchmark');
    expect(trainedOnSummary(null)).toBeNull();
    expect(trainedOnSummary({ trainedOn: { synthetic: false } })).toBe('labelled_data');
    expect(trainedOnSummary({ trainedOn: { synthetic: true } })).toBe('synthetic');
  });
});

describe('analyzeLive: the gated hybrid', () => {
  test('method hybrid_gated, its name and versions.model = the modelId', () => {
    const a = analyzeLive('Kal subah AC ki service karwani hai, Rawalpindi mein', NOW);
    expect(a.method).toBe('hybrid_gated');
    expect(a.methodName).toBe(CONFIG.METHOD_NAMES.hybrid_gated);
    expect(a.versions).toEqual({ ...rulesOf('x').versions, model: 'a6f9922d0660' });
    expect(JSON.stringify(a)).not.toMatch(/score|probab|confiden|percent|%|smart|intelligent|\bAI\b/i);
  });

  test.each([
    'Kal subah AC ki service karwani hai, Rawalpindi mein',
    'Bathroom ka nalka tapak raha hai, plumber chahiye',
    'need an electrician, the wiring of one room is burnt',
    'پلمبر چاہیے، کچن کا نلکا ٹپک رہا ہے',
  ])('where the rules find a trade, the output is exactly the rules\' output (trade, skills, notes): %s', (text) => {
    const rules = rulesOf(text);
    expect(rules.category.suggested).not.toBeNull();
    expect(rules.category.tie).toBe(false);
    expect(analyzeLive(text, NOW)).toEqual({ ...rules, method: 'hybrid_gated', methodName: CONFIG.METHOD_NAMES.hybrid_gated, versions: { ...rules.versions, model: 'a6f9922d0660' } });
  });

  test.each([
    ['zzz qqq xyz', 'no_known_word'],
    ['shukriya', 'no_known_word'],
    ['mera masla hal kar dein', 'none_class'],
    ['driver chahiye', 'none_class'],
  ])('no trade word and the model knows no word or says "none": no trade (%s, %s)', (text, reason) => {
    expect(rulesOf(text).category.suggested).toBeNull();
    expect(predictDetailed(LIVE_MODEL_FILE, text).reason).toBe(reason);
    const a = analyzeLive(text, NOW);
    expect(a.category).toMatchObject({ suggested: null, source: null });
    expect(a.skills).toEqual([]);
    expect(a.missing).toContain('category');
  });

  test.each([
    ['Roof ka masla hai', 'construction_masonry', 'roof'],
    ['Tank ka masla hai', 'plumbing_sanitary', 'tank'],
    ['پانی کا مسئلہ ہے', 'plumbing_sanitary', 'پانی'],
  ])('no trade word but a clear content word: the classifier\'s trade stays, with that word as its reason (%s)', (text, trade, word) => {
    expect(rulesOf(text).category.suggested).toBeNull();
    expect(analyzeLive(text, NOW).category).toMatchObject({ suggested: trade, source: 'nb', words: [word] });
  });

  test('no trade word and no clear content word: no trade any more; the plain hybrid would have guessed one', () => {
    const text = 'Hello, kya haal hai';
    expect(rulesOf(text).category.suggested).toBeNull();
    expect(predict(LIVE_MODEL_FILE, text).suggested).not.toBeNull();
    expect(predictDetailed(LIVE_MODEL_FILE, text, { minEvidence: CONFIG.NB_MIN_EVIDENCE }).reason).toBe('weak_evidence');
    expect(analyzeLive(text, NOW).category).toMatchObject({ suggested: null, source: null });
  });
});
