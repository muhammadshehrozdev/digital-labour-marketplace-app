// Module 6: the reject option with the LIVE model and the chosen δ (NB_MIN_EVIDENCE),
// written BEFORE the one exploratory run. The texts come from tests/fixtures/gateExamples.js (shared with the e2e test);
// the kept-suggestion example is a DEVELOPMENT item (checked against the committed split), never a test item and
// never a check-set text.
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeJob } from '../../services/jobAnalyzer/index.js';
import { LIVE_MODEL, NB_MIN_EVIDENCE } from '../../config/jobAnalyzer.js';
import { FILLER_WORDS_VERSION } from '../../config/fillerWords.js';
import { loadJobDataset } from '../../evaluation/job-analysis/dataset.js';
import { loadCheckSet } from '../../evaluation/job-analysis/checkSet.js';
import { EVALUATION_NOW } from '../../evaluation/job-analysis/systems.js';
import { GATE_GRID } from '../../evaluation/job-analysis/chooseGate.js';
import { E2E_IRRELEVANT, E2E_RELEVANT, IRRELEVANT, IRRELEVANT_LATIN, IRRELEVANT_URDU, RULES_TRADE } from '../fixtures/gateExamples.js';

const EVAL = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'evaluation', 'job-analysis');
const GATE = JSON.parse(readFileSync(join(EVAL, 'results', 'GATE-dev-2026-12-04.json'), 'utf8'));
const SPLIT = JSON.parse(readFileSync(join(EVAL, 'results', 'BENCHMARK-split-2026-12-03-f3329b16.json'), 'utf8'));
const BENCH = loadJobDataset(join(EVAL, 'benchmark', 'job-benchmark-v1.csv'));
const now = EVALUATION_NOW;
const gated = (text) => analyzeJob(text, { now, method: 'hybrid_gated', model: LIVE_MODEL }).category;

// A development item (Urdu script) whose trade the word lists do not find; the gated classifier keeps it.
const DEV_KEPT = { id: 'j-0019', text: 'لوڈشیڈنگ میں UPS لوڈ نہیں اٹھاتا', category: 'electrical_solar', word: 'ups' };

describe('δ is the one jobs:choose-gate chose on the development file (results/GATE-dev-2026-12-04.json)', () => {
  test('NB_MIN_EVIDENCE = the chosen δ, from the grid, on the live model\'s development file, with this filler list', () => {
    expect(NB_MIN_EVIDENCE).toBe(GATE.chosen.delta);
    expect(GATE_GRID).toContain(NB_MIN_EVIDENCE);
    expect(GATE.dataset).toMatchObject({ file: 'dev.benchmark.csv', sha256: LIVE_MODEL.trainedOn.sha256 });
    expect(GATE.fillerWords.version).toBe(FILLER_WORDS_VERSION);
    expect(GATE).toMatchObject({ synthetic: true, protocol: 'Protocol changes 7 c', params: { alpha: 0.5, ngram: 2, minDf: 2 }, folds: 5, seed: 20261124 });
  });

  test('the rule, re-checked from the saved counts: the smallest δ with trades on at most 10% of the "none" items', () => {
    const ok = GATE.rows.filter((r) => r.suggestionsOnNone / GATE.noneItems <= 0.1).map((r) => r.delta);
    expect(GATE.chosen.delta).toBe(ok.length ? Math.min(...ok) : 3.0);
  });
});

describe('irrelevant texts get no trade (plan 7.3)', () => {
  test('the fixture: 16 in English and Roman Urdu, 5 in Urdu script; none is a check-set text', () => {
    expect([IRRELEVANT_LATIN.length, IRRELEVANT_URDU.length]).toEqual([16, 5]);
    const check = new Set(loadCheckSet(join(EVAL, 'benchmark', 'irrelevant-check-v1.csv')).items.map((it) => it.text.toLowerCase()));
    const bench = new Set(BENCH.items.map((it) => it.text.toLowerCase()));
    for (const t of IRRELEVANT) expect(check.has(t.toLowerCase()) || bench.has(t.toLowerCase()), t).toBe(false);
    for (const t of Object.values(E2E_IRRELEVANT).flat()) expect(IRRELEVANT, t).toContain(t);
  });

  test.each(IRRELEVANT)('%s: no trade, no reasons', (text) => {
    expect(gated(text)).toMatchObject({ suggested: null, source: null });
    expect(gated(text).words ?? []).toEqual([]);
  });
});

describe('what stays', () => {
  test(`"${RULES_TRADE.text}": the word lists' trade, exactly as the rules give it`, () => {
    const rules = analyzeJob(RULES_TRADE.text, { now }).category;
    expect(gated(RULES_TRADE.text)).toMatchObject({ suggested: RULES_TRADE.category, source: 'rules' });
    expect(gated(RULES_TRADE.text)).toMatchObject({ suggested: rules.suggested, words: rules.words });
  });

  test(`a clear development text keeps the classifier's suggestion (${DEV_KEPT.id}, its reason "${DEV_KEPT.word}")`, () => {
    // it IS a development item: in the committed split's dev ids, with this exact text in the committed benchmark
    expect(SPLIT.dev.ids).toContain(DEV_KEPT.id);
    expect(SPLIT.test.ids).not.toContain(DEV_KEPT.id);
    expect(BENCH.items.find((it) => it.id === DEV_KEPT.id)).toMatchObject({ text: DEV_KEPT.text, gold: { category: DEV_KEPT.category } });
    expect(analyzeJob(DEV_KEPT.text, { now }).category.suggested).toBeNull();
    expect(gated(DEV_KEPT.text)).toMatchObject({ suggested: DEV_KEPT.category, source: 'nb' });
    expect(gated(DEV_KEPT.text).words).toContain(DEV_KEPT.word);
  });

  test.each(E2E_RELEVANT)('the e2e test\'s relevant text $text: $category from $source', ({ text, category, source, word }) => {
    expect(gated(text)).toMatchObject({ suggested: category, source });
    if (word) expect(gated(text).words).toEqual([word]);
  });
});
