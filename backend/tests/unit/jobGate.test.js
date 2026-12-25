// Module 6: the reject option of the classifier.
// The classifier may suggest trade c only if the text has a CONTENT feature f (in the vocabulary, not filler-only) with
//   log P(f | c) - log P(f | none) >= delta
// Hand-worked numbers on tiny SYNTHETIC models; the live model only for "nothing changes without the option".
import { describe, test, expect } from 'vitest';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { FILLER_WORDS, FILLER_PHRASES, FILLER_WORDS_VERSION, isFillerFeature } from '../../config/fillerWords.js';
import { train, predict, predictDetailed } from '../../services/jobAnalyzer/naiveBayes.js';
import { analyzeJob } from '../../services/jobAnalyzer/index.js';
import { jobTokens } from '../../services/jobAnalyzer/tokens.js';
import { METHODS, METHOD_NAMES, LIVE_MODEL, NB_MIN_EVIDENCE, LIVE_METHOD } from '../../config/jobAnalyzer.js';
import { SKILLS } from '../../config/skillTaxonomy.js';
import { SKILL_PHRASES, TASK_TYPE_WORDS } from '../../config/jobPhrases.js';
import { loadJobDataset } from '../../evaluation/job-analysis/dataset.js';
import { buildSystems, SYSTEM_NAMES, EVALUATION_NOW } from '../../evaluation/job-analysis/systems.js';
import { CHECK_KINDS, CHECK_SET_MARK, checkCheckSet, loadCheckSet } from '../../evaluation/job-analysis/checkSet.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const BACKEND = join(HERE, '..', '..');
const EVAL = join(BACKEND, 'evaluation', 'job-analysis');
const r4 = (x) => Math.round(x * 10000) / 10000;
const sha = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');

// The 480 development texts of the synthetic benchmark (ids from the committed split record). Never the test file.
const SPLIT = JSON.parse(readFileSync(join(EVAL, 'results', 'BENCHMARK-split-2026-12-03-f3329b16.json'), 'utf8'));
const BENCH = loadJobDataset(join(EVAL, 'benchmark', 'job-benchmark-v1.csv'));
const DEV = BENCH.items.filter((it) => new Set(SPLIT.dev.ids).has(it.id));
const SNAPSHOT = JSON.parse(readFileSync(join(HERE, '..', 'fixtures', 'jobGateSnapshot.json'), 'utf8'));

describe('the filler list (config/fillerWords.js)', () => {
  test('a version, and every word is exactly the token the model sees (normalised as jobTokens normalises)', () => {
    expect(FILLER_WORDS_VERSION).toBe('2026-12-04-v1');
    expect(FILLER_WORDS.size).toBeGreaterThan(150);
    for (const w of FILLER_WORDS) expect(jobTokens(w), w).toEqual([w]);
    for (const p of FILLER_PHRASES) expect(jobTokens(p).join(' '), p).toBe(p);
    expect([...FILLER_PHRASES]).toEqual(['theek hai', 'ٹھیک ہے']);
  });

  test('the words the batch adds are there (normalised), in Roman Urdu and in Urdu script', () => {
    const added = ['liye', 'lie', 'wala', 'wali', 'wale', 'sakte', 'sakta', 'sakti', 'de', 'do', 'dein', 'mujhe', 'mera', 'meri', 'mere', 'hum', 'ji', 'haan', 'acha', 'ok',
      'لیے', 'لئے', 'والا', 'والی', 'والے', 'سکتے', 'سکتا', 'سکتی', 'دے', 'دو', 'دیں', 'مجھے', 'میرا', 'میری', 'میرے', 'ہم', 'جی', 'ہاں', 'اچھا', 'اوکے'];
    for (const w of added) expect(FILLER_WORDS.has(jobTokens(w).join(' ')), w).toBe(true);
  });

  test('never a trade, appliance, part or problem word (named ones)', () => {
    for (const w of ['theek', 'kharab', 'kaam', 'ghar', 'light', 'pani', 'bijli', 'deewar', 'kamra', 'kamre', 'nalka', 'pankha', 'leak', 'rang', 'plumber',
      'ٹھیک', 'خراب', 'کام', 'گھر', 'لائٹ', 'پانی', 'بجلی', 'دیوار', 'کمرہ', 'کمرے', 'نلکا', 'پنکھا']) {
      expect(isFillerFeature(jobTokens(w).join(' ')), w).toBe(false);
    }
  });

  test('no overlap with the word lists: no term (taxonomy terms, problem phrases, kind-of-work words) is filler-only', () => {
    const terms = [...SKILLS.flatMap((s) => [...s.strong, ...s.weak]), ...Object.values(SKILL_PHRASES).flat(), ...TASK_TYPE_WORDS.flatMap(([, list]) => list)]
      .flatMap((t) => t.split(' + '))
      .map((t) => jobTokens(t).join(' '))
      .filter(Boolean);
    expect(terms.length).toBeGreaterThan(600);
    expect(terms.filter(isFillerFeature)).toEqual([]);
  });

  test('isFillerFeature: every token a filler word, or the whole feature a filler phrase', () => {
    expect(['ke liye', 'kya haal', 'hai', 'mujhe', 'karna hai', 'theek hai', 'ٹھیک ہے', 'کے لیے'].map(isFillerFeature)).toEqual(Array(8).fill(true));
    expect(['theek', 'theek karna', 'ka kaam', 'nalka', 'hai nalka', 'theek hai bhai'].map(isFillerFeature)).toEqual(Array(6).fill(false));
  });
});

// A tiny hand-made model. alpha 1, unigrams, minDf 1. Vocabulary (7): haal hai hello kya leak nalka tapak
//   plumbing: nalka 2, tapak 1, leak 1, hai 2 (total 6)   P(f | plumbing) = (n + 1) / 13
//   none:     hello 1, hai 2, kya 1, haal 1   (total 5)   P(f | none)     = (n + 1) / 12
const TINY = train([
  { text: 'nalka tapak hai', label: 'plumbing_sanitary' }, { text: 'nalka leak hai', label: 'plumbing_sanitary' },
  { text: 'hello hai', label: 'none' }, { text: 'kya haal hai', label: 'none' },
], { alpha: 1, ngram: 1, minDf: 1 });
// The same model with made-up words in place of the trade words (the word lists know none of them): qorb = nalka,
// zint = tapak, vlop = leak. Same numbers: evidence(qorb) = ln(36/13) = 1.0186.
const MADE_UP_ITEMS = [
  { text: 'qorb zint hai', label: 'plumbing_sanitary' }, { text: 'qorb vlop hai', label: 'plumbing_sanitary' },
  { text: 'hello hai', label: 'none' }, { text: 'kya haal hai', label: 'none' },
];
const MADE_UP = train(MADE_UP_ITEMS, { alpha: 1, ngram: 1, minDf: 1 });

describe('the gate on a tiny hand-made model', () => {
  test('the evidence value is log P(f|c) - log P(f|none): nalka = ln(3/13) - ln(1/12) = ln(36/13) = 1.0186', () => {
    const d = predictDetailed(TINY, 'nalka hai', { minEvidence: 1.0 });
    expect(d.suggested).toBe('plumbing_sanitary');
    expect(d.evidence.map((e) => [e.word, r4(e.value)])).toEqual([['nalka', 1.0186]]);
    expect(d.words).toEqual(['nalka']); // the reasons are exactly the words that passed
    expect(d.reason).toBeNull();
  });

  test('delta above every content feature: no trade, reason weak_evidence, ranked and words empty', () => {
    const d = predictDetailed(TINY, 'nalka hai', { minEvidence: 1.5 });
    expect(d).toMatchObject({ suggested: null, ranked: [], words: [], reason: 'weak_evidence' });
    expect(predict(TINY, 'nalka hai', { minEvidence: 1.5 })).toEqual({ suggested: null, ranked: [], words: [] });
    // the same text without the gate: the trade
    expect(predict(TINY, 'nalka hai').suggested).toBe('plumbing_sanitary');
  });

  test('evidence is sorted by its value (then the word), and the reasons are at most five', () => {
    // tapak and leak: ln(2/13) - ln(1/12) = ln(24/13) = 0.6131 each; nalka 1.0186
    const d = predictDetailed(TINY, 'leak tapak nalka', { minEvidence: 0.5 });
    expect(d.evidence.map((e) => [e.word, r4(e.value)])).toEqual([['nalka', 1.0186], ['leak', 0.6131], ['tapak', 0.6131]]);
    expect(d.words).toEqual(['nalka', 'leak', 'tapak']);
    const many = train([
      { text: 'qa qb qc qd qe qf qg', label: 'plumbing_sanitary' }, { text: 'qa qb qc qd qe qf qg', label: 'plumbing_sanitary' },
      { text: 'zz', label: 'none' },
    ], { alpha: 1, ngram: 1, minDf: 1 });
    const seven = predictDetailed(many, 'qa qb qc qd qe qf qg', { minEvidence: 0 });
    expect([seven.evidence.length, seven.words]).toEqual([7, ['qa', 'qb', 'qc', 'qd', 'qe']]);
  });

  test('how often a feature occurs does not matter', () => {
    expect(r4(predictDetailed(TINY, 'nalka nalka nalka', { minEvidence: 1 }).evidence[0].value)).toBe(1.0186);
  });

  test('filler words never count as evidence, however strong they are for the trade', () => {
    // alpha 1, ngram 2, minDf 1. V (7): haal hello mujhe "mujhe nalka" "mujhe tapak" nalka tapak
    //   plumbing: mujhe 2, nalka 1, tapak 1, the two pairs 1 each (total 6): P = (n + 1) / 13; none: hello 1, haal 1: P = (n + 1) / 9
    //   mujhe: ln(3/13) - ln(1/9) = ln(27/13) = 0.7309 (the strongest, but a filler word)
    //   nalka and "mujhe nalka": ln(2/13) - ln(1/9) = ln(18/13) = 0.3254 (content features; the pair has one real word)
    const m = train([
      { text: 'mujhe nalka', label: 'plumbing_sanitary' }, { text: 'mujhe tapak', label: 'plumbing_sanitary' },
      { text: 'hello', label: 'none' }, { text: 'haal', label: 'none' },
    ], { alpha: 1, ngram: 2, minDf: 1 });
    expect(predict(m, 'mujhe').suggested).toBe('plumbing_sanitary');
    expect(predictDetailed(m, 'mujhe', { minEvidence: 0 })).toMatchObject({ suggested: null, reason: 'weak_evidence', evidence: [] });
    expect(predictDetailed(m, 'mujhe nalka', { minEvidence: 0.5 })).toMatchObject({ suggested: null, reason: 'weak_evidence' });
    const d = predictDetailed(m, 'mujhe nalka', { minEvidence: 0.3 });
    expect(d.evidence.map((e) => [e.word, r4(e.value)])).toEqual([['mujhe nalka', 0.3254], ['nalka', 0.3254]]);
    expect(d.words).toEqual(['mujhe nalka', 'nalka']);
  });

  test('the top class none and no known word keep their own reasons (the gate looks only at a trade)', () => {
    expect(predictDetailed(TINY, 'hello kya haal', { minEvidence: 2 }).reason).toBe('none_class');
    expect(predictDetailed(TINY, 'omega', { minEvidence: 2 }).reason).toBe('no_known_word');
  });

  test('the option needs a model with the class none and a number', () => {
    const noNone = train([{ text: 'fan', label: 'A' }, { text: 'pipe', label: 'B' }], { label: 'toy', labels: ['A', 'B'], alpha: 1, ngram: 1, minDf: 1 });
    expect(() => predictDetailed(noNone, 'fan', { minEvidence: 1 })).toThrow('the class "none"');
    expect(() => predictDetailed(TINY, 'nalka', { minEvidence: 'two' })).toThrow('minEvidence must be a number');
  });
});

describe('without the option nothing changes (the hashes were computed before the gate code existed)', () => {
  test(`the live model on the ${DEV.length} development texts: predictDetailed, predict, nb and hybrid are byte-for-byte the same`, () => {
    expect(DEV).toHaveLength(SNAPSHOT.items);
    expect(LIVE_MODEL.modelId).toBe(SNAPSHOT.model);
    const run = (fn) => sha(DEV.map((it) => fn(it.text)));
    expect(run((t) => predictDetailed(LIVE_MODEL, t))).toBe(SNAPSHOT.predictDetailed);
    expect(run((t) => predictDetailed(LIVE_MODEL, t, {}))).toBe(SNAPSHOT.predictDetailed);
    expect(run((t) => predict(LIVE_MODEL, t))).toBe(SNAPSHOT.predict);
    expect(run((t) => analyzeJob(t, { now: EVALUATION_NOW, method: 'nb', model: LIVE_MODEL }))).toBe(SNAPSHOT.nb);
    expect(run((t) => analyzeJob(t, { now: EVALUATION_NOW, method: 'hybrid', model: LIVE_MODEL }))).toBe(SNAPSHOT.hybrid);
  });
});

describe('the method hybrid_gated (services/jobAnalyzer/index.js)', () => {
  const now = EVALUATION_NOW;
  const named = (a) => ({ ...a, method: 'X', methodName: 'X' });

  test('config: a method, a plain name, NB_MIN_EVIDENCE, and the live method (hybrid_gated)', () => {
    expect(METHODS).toEqual(['rules', 'nb', 'hybrid', 'hybrid_gated']);
    expect(METHOD_NAMES.hybrid_gated).toBe('rule-based word lists first; the naive Bayes classifier only when the word lists give no trade and the text has clear words for that trade');
    expect(NB_MIN_EVIDENCE === null || Number.isFinite(NB_MIN_EVIDENCE)).toBe(true);
    expect(LIVE_METHOD).toBe('hybrid_gated');
  });

  test('= hybrid whenever the word lists give a trade (every development text with a word-list trade)', () => {
    const withTrade = DEV.filter((it) => analyzeJob(it.text, { now }).category.suggested !== null);
    expect(withTrade.length).toBeGreaterThan(100);
    for (const delta of [1, 2, 100]) {
      for (const it of withTrade) {
        const gated = analyzeJob(it.text, { now, method: 'hybrid_gated', model: LIVE_MODEL, minEvidence: delta });
        expect(gated.method).toBe('hybrid_gated');
        expect(named(gated), it.id).toEqual(named(analyzeJob(it.text, { now, method: 'hybrid', model: LIVE_MODEL })));
      }
    }
  });

  test('a rejected suggestion = the word lists\' "no trade" output, with the method\'s name and the model id', () => {
    // every text where the hybrid's trade comes from the classifier, at a delta no feature can reach
    const fromNb = DEV.filter((it) => analyzeJob(it.text, { now, method: 'hybrid', model: LIVE_MODEL }).category.source === 'nb').slice(0, 40);
    expect(fromNb.length).toBeGreaterThan(10);
    for (const it of fromNb) {
      const rules = analyzeJob(it.text, { now });
      const gated = analyzeJob(it.text, { now, method: 'hybrid_gated', model: LIVE_MODEL, minEvidence: 1000 });
      expect(gated, it.id).toEqual({ ...rules, method: 'hybrid_gated', methodName: METHOD_NAMES.hybrid_gated, versions: { ...rules.versions, model: LIVE_MODEL.modelId } });
      expect(gated.category).toMatchObject({ suggested: null, source: null });
      expect(gated.missing).toContain('category');
    }
  });

  test('a kept suggestion: the trade, its source nb, and the reasons are the evidence words', () => {
    // made-up words, so that the word lists find no trade and the classifier answers
    const a = analyzeJob('qorb hai', { now, method: 'hybrid_gated', model: MADE_UP, minEvidence: 1 });
    expect(a.category).toMatchObject({ suggested: 'plumbing_sanitary', source: 'nb', words: ['qorb'] });
    expect(analyzeJob('qorb hai', { now, method: 'hybrid_gated', model: MADE_UP, minEvidence: 1.5 }).category).toMatchObject({ suggested: null, source: null });
  });

  test('hybrid_gated needs a delta: no number, no silent ungated answer', () => {
    expect(() => analyzeJob('qorb hai', { now, method: 'hybrid_gated', model: MADE_UP, minEvidence: null })).toThrow('hybrid_gated');
  });

  test('every method runs and names itself (the admin "Try the analyzer" shows any live method)', () => {
    for (const method of METHODS) {
      const a = analyzeJob('Kamre ki deewar mein darar hai', { now, method, model: method === 'rules' ? null : LIVE_MODEL, minEvidence: 2 });
      expect(a.method).toBe(method);
      expect(a.methodName).toBe(METHOD_NAMES[method] ?? 'rule-based word lists');
      expect(Object.keys(a).sort()).toEqual(Object.keys(analyzeJob('x', { now })).sort());
    }
  });
});

describe('the evaluation systems: hybrid_gated only for new runs', () => {
  test('SYSTEM_NAMES lists it; buildSystems builds it only with a delta (the confirmatory evaluate.js passes none)', () => {
    expect(SYSTEM_NAMES.at(-1)).toBe('hybrid_gated');
    expect(Object.keys(buildSystems({ model: LIVE_MODEL }))).not.toContain('hybrid_gated');
    const systems = buildSystems({ model: LIVE_MODEL, minEvidence: 2 });
    expect(Object.keys(systems)).toContain('hybrid_gated');
    expect(systems.hybrid_gated('Bathroom ka nalka tapak raha hai').category).toBe('plumbing_sanitary');
  });
});

describe('the check set (benchmark/irrelevant-check-v1.csv)', () => {
  const file = join(EVAL, 'benchmark', 'irrelevant-check-v1.csv');
  const set = loadCheckSet(file);

  test('marked synthetic; 200 rows; 10 per script and kind; unique ids and texts; no benchmark text', () => {
    expect(readFileSync(file, 'utf8').startsWith(CHECK_SET_MARK)).toBe(true);
    expect(set).toMatchObject({ synthetic: true, file: 'irrelevant-check-v1.csv' });
    expect(set.items).toHaveLength(200);
    expect(CHECK_KINDS).toEqual(['greeting', 'personal', 'question', 'other_service', 'gibberish']);
    expect(checkCheckSet(set.items, { benchmarkTexts: BENCH.items.map((it) => it.text) })).toEqual({ rows: 200, cells: 20, perCell: 10, benchmarkTexts: 0 });
    expect(set.items[0].id).toBe('ic-001');
    expect(set.items.at(-1).id).toBe('ic-200');
  });

  test('the checks refuse a bad set: a wrong count, a duplicate, a benchmark text, an unknown kind, no mark', () => {
    const items = set.items;
    expect(() => checkCheckSet(items.slice(1), { benchmarkTexts: [] })).toThrow('200 rows');
    expect(() => checkCheckSet([...items.slice(0, 199), { ...items[199], text: items[0].text }], { benchmarkTexts: [] })).toThrow('twice');
    expect(() => checkCheckSet(items, { benchmarkTexts: [` ${items[5].text.toUpperCase()} `] })).toThrow('benchmark text');
    const dir = mkdtempSync(join(tmpdir(), 'dlm-check-'));
    writeFileSync(join(dir, 'a.csv'), `${CHECK_SET_MARK}\nid,script,kind,text\nic-001,english,small_talk,hi\n`);
    expect(() => loadCheckSet(join(dir, 'a.csv'))).toThrow('kind');
    writeFileSync(join(dir, 'b.csv'), 'id,script,kind,text\nic-001,english,greeting,hi\n');
    expect(() => loadCheckSet(join(dir, 'b.csv'))).toThrow('SYNTHETIC CHECK SET');
  });

  test('the check-set tools never import the analyzer or the word lists', () => {
    const src = readFileSync(join(EVAL, 'checkSet.js'), 'utf8');
    expect(src).not.toMatch(/jobAnalyzer|jobPhrases|naiveBayes|jobRules|skillTaxonomy/);
  });
});

describe('npm run jobs:try shows the gated method', () => {
  test('with --model and --min-evidence: a "Hybrid, gated" table with the method\'s name and delta', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dlm-try-gate-'));
    const file = join(dir, 'tiny.synthetic.json');
    writeFileSync(file, JSON.stringify(train(MADE_UP_ITEMS, { alpha: 1, ngram: 1, minDf: 1, trainedOn: { file: 'tiny', synthetic: true } })));
    const run = (...extra) => execFileSync(process.execPath, ['scripts/jobsTry.js', 'qorb hai', '--model', file, '--now', '2026-11-24T10:00:00+05:00', ...extra], { encoding: 'utf8', cwd: BACKEND });
    const kept = run('--min-evidence', '1');
    expect(kept).toMatch(/Hybrid, gated \(delta 1\)\s+\(rule-based word lists first; the naive Bayes classifier only when the word lists give no trade and the text has clear words for that trade;/);
    expect(kept).toMatch(/Hybrid, gated[\s\S]*trade \(category\)\s+plumbing_sanitary\s+qorb/);
    const rejected = run('--min-evidence', '2');
    expect(rejected).toMatch(/Hybrid, gated \(delta 2\)[\s\S]*trade \(category\)\s+-/);
  });
  test('a model without the class "none" (an old fixture): the gated table is not shown, the rest still works', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dlm-try-gate-'));
    const file = join(dir, 'no-none.synthetic.json');
    writeFileSync(file, JSON.stringify(train([
      { text: 'qorb zint', label: 'plumbing_sanitary' }, { text: 'vlop haal', label: 'electrical_solar' },
    ], { alpha: 1, ngram: 1, minDf: 1, trainedOn: { file: 'tiny', synthetic: true } })));
    // no --min-evidence: δ = NB_MIN_EVIDENCE (a number)
    const out = execFileSync(process.execPath, ['scripts/jobsTry.js', 'qorb hai', '--model', file], { cwd: BACKEND, encoding: 'utf8' });
    expect(out).toMatch(/Hybrid\s+\(rule-based/);
    expect(out).toMatch(/Hybrid, gated: not shown \(the model has no class "none"\)/);
  });
});
