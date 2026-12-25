// Module 6: the team's own multinomial naive Bayes classifier, the hybrid, and the production loader
// check. Hand-worked numbers of 6.5 of the batch plan (4 decimals). Every text here is SYNTHETIC.
import { describe, test, expect, vi } from 'vitest';
import { join } from 'node:path';
import {
  train, predict, predictDetailed, features, checkModel, checkModelForDisk, labelsWithoutData, modelIdOf,
} from '../../services/jobAnalyzer/naiveBayes.js';
import { analyzeJob } from '../../services/jobAnalyzer/index.js';
import { chooseLiveAnalyzer, analyzeLive, liveAnalyzer } from '../../services/jobAnalyzer/live.js';
import { CATEGORY_IDS, SKILLS } from '../../config/skillTaxonomy.js';
import { loadJobDataset } from '../../evaluation/job-analysis/dataset.js';
import { stratifiedSplit, examplesFor } from '../../evaluation/job-analysis/cv.js';
import { seededRandom } from '../../evaluation/skill-extraction/metrics.js';

const NOW = new Date('2026-11-24T10:00:00+05:00');
const TOY = [
  { text: 'fan kharab', label: 'A' },
  { text: 'fan wiring', label: 'A' },
  { text: 'pipe leak', label: 'B' },
];
const toy = (minDf = 1) => train(TOY, { label: 'toy', labels: ['A', 'B'], alpha: 1, ngram: 1, minDf });
const r4 = (x) => Math.round(x * 10000) / 10000;
const P = (m, label, word) => Math.exp(m.logLikelihood[label][m.vocab.indexOf(word)]);

describe('hand-worked example (6.5): alpha = 1, unigrams, minDf = 1', () => {
  const m = toy();
  test('priors', () => {
    expect(r4(Math.exp(m.logPrior.A))).toBe(0.6667);
    expect(r4(Math.exp(m.logPrior.B))).toBe(0.3333);
  });
  test('likelihoods of A', () => {
    expect(['fan', 'kharab', 'wiring', 'pipe', 'leak'].map((w) => r4(P(m, 'A', w)))).toEqual([0.3333, 0.2222, 0.2222, 0.1111, 0.1111]);
  });
  test('likelihoods of B', () => {
    expect(['fan', 'pipe', 'leak', 'kharab', 'wiring'].map((w) => r4(P(m, 'B', w)))).toEqual([0.1429, 0.2857, 0.2857, 0.1429, 0.1429]);
  });
  test('"fan leak": s(A), s(B), prediction, margin, words', () => {
    const d = predictDetailed(m, 'fan leak');
    expect([r4(d.scores.A), r4(d.scores.B), d.suggested, r4(d.margin)]).toEqual([-3.7013, -4.2973, 'A', 0.596]);
    expect(d.words).toEqual(['fan']);
    expect(r4(d.contributions[0].push)).toBe(0.8473);
    const leak = m.vocab.indexOf('leak');
    expect(r4(m.logLikelihood.A[leak] - m.logLikelihood.B[leak])).toBe(-0.9445); // negative: not listed
  });
  test('"pipe"', () => {
    const d = predictDetailed(m, 'pipe');
    expect([r4(d.scores.A), r4(d.scores.B), d.suggested, r4(d.margin)]).toEqual([-2.6027, -2.3514, 'B', 0.2513]);
  });
  test('"tap fan": the unknown word "tap" is ignored', () => {
    const d = predictDetailed(m, 'tap fan');
    expect([r4(d.scores.A), r4(d.scores.B), d.suggested, r4(d.margin)]).toEqual([-1.5041, -3.0445, 'A', 1.5404]);
  });
  test('minDf = 2: the vocabulary is [fan]; for "fan leak" the likelihoods are equal and the prior decides', () => {
    const m2 = toy(2);
    expect(m2.vocab).toEqual(['fan']);
    expect(P(m2, 'A', 'fan')).toBeCloseTo(1, 12);
    expect(P(m2, 'B', 'fan')).toBeCloseTo(1, 12);
    expect(predict(m2, 'fan leak').suggested).toBe('A');
  });
});

describe('the class "none" and no suggestion without evidence (hand-worked, 4 decimals)', () => {
  // Placeholder words only. Training (alpha = 1, unigrams, minDf = 1):
  //   A "alpha beta", A "alpha", B "gamma", none "delta beta", none "delta"
  // N = 5: P(A) = 2/5 = 0.4, P(B) = 1/5 = 0.2, P(none) = 2/5 = 0.4. V = {alpha, beta, delta, gamma}, |V| = 4.
  //   A    counts alpha 2, beta 1 (total 3), denominator 3 + 4 = 7: alpha 3/7 = 0.4286, beta 2/7 = 0.2857, delta and
  //        gamma 1/7 = 0.1429
  //   B    gamma 1 (total 1), denominator 1 + 4 = 5: gamma 2/5 = 0.4, the others 1/5 = 0.2
  //   none delta 2, beta 1 (total 3), denominator 7: delta 3/7, beta 2/7, alpha and gamma 1/7
  // (ln 0.4 = -0.9163, ln 0.2 = -1.6094, ln 3/7 = -0.8473, ln 2/7 = -1.2528, ln 1/7 = -1.9459, ln 2/5 = -0.9163)
  const T3 = [
    { text: 'alpha beta', label: 'A' }, { text: 'alpha', label: 'A' }, { text: 'gamma', label: 'B' },
    { text: 'delta beta', label: 'none' }, { text: 'delta', label: 'none' },
  ];
  const m = train(T3, { label: 'toy', labels: ['A', 'B', 'none'], alpha: 1, ngram: 1, minDf: 1 });

  test('priors and likelihoods', () => {
    expect(m.vocab).toEqual(['alpha', 'beta', 'delta', 'gamma']);
    expect(['A', 'B', 'none'].map((c) => r4(Math.exp(m.logPrior[c])))).toEqual([0.4, 0.2, 0.4]);
    expect(m.vocab.map((w) => r4(P(m, 'A', w)))).toEqual([0.4286, 0.2857, 0.1429, 0.1429]);
    expect(m.vocab.map((w) => r4(P(m, 'B', w)))).toEqual([0.2, 0.2, 0.2, 0.4]);
    expect(m.vocab.map((w) => r4(P(m, 'none', w)))).toEqual([0.1429, 0.2857, 0.4286, 0.1429]);
  });

  test('"delta beta": none wins -> NO trade; ranked lists the trades only; no words', () => {
    // s(A)    = -0.9163 + ln 1/7 + ln 2/7 = -0.9163 - 1.9459 - 1.2528 = -4.1150
    // s(B)    = -1.6094 + 2 x ln 1/5      = -4.8283
    // s(none) = -0.9163 + ln 3/7 + ln 2/7 = -0.9163 - 0.8473 - 1.2528 = -3.0164  (the top class)
    const d = predictDetailed(m, 'delta beta');
    expect([r4(d.scores.A), r4(d.scores.B), r4(d.scores.none)]).toEqual([-4.115, -4.8283, -3.0164]);
    expect(d).toMatchObject({ suggested: null, ranked: ['A', 'B'], words: [], reason: 'none_class' });
    expect(predict(m, 'delta beta')).toEqual({ suggested: null, ranked: ['A', 'B'], words: [] });
  });

  test('"alpha beta": the trade A wins; the runner-up is none, so the words compare A with none', () => {
    // s(A)    = -0.9163 + ln 3/7 + ln 2/7 = -3.0164   (the top class)
    // s(none) = -0.9163 + ln 1/7 + ln 2/7 = -4.1150   (the runner-up)
    // s(B)    = -1.6094 + 2 x ln 1/5      = -4.8283
    // margin = -3.0164 - (-4.1150) = 1.0986 (= ln 3); push(alpha) = ln 3/7 - ln 1/7 = ln 3 = 1.0986 > 0;
    // push(beta) = ln 2/7 - ln 2/7 = 0 (not listed) -> words [alpha]; ranked [A, B] (never "none")
    const d = predictDetailed(m, 'alpha beta');
    expect([r4(d.scores.A), r4(d.scores.B), r4(d.scores.none)]).toEqual([-3.0164, -4.8283, -4.115]);
    expect([d.suggested, r4(d.margin), d.words, r4(d.contributions[0].push), d.reason]).toEqual(['A', 1.0986, ['alpha'], 1.0986, null]);
    expect(predict(m, 'alpha beta')).toEqual({ suggested: 'A', ranked: ['A', 'B'], words: ['alpha'] });
  });

  test('"alpha gamma": A wins against B (the runner-up is a trade)', () => {
    // s(A) = -0.9163 + ln 3/7 + ln 1/7 = -3.7095; s(B) = -1.6094 - 1.6094 - 0.9163 = -4.1352;
    // s(none) = -0.9163 - 1.9459 - 1.9459 = -4.8081; margin 0.4257; push(alpha) = ln 3/7 - ln 1/5 = 0.7621,
    // push(gamma) = ln 1/7 - ln 2/5 = -1.0296 (not listed)
    const d = predictDetailed(m, 'alpha gamma');
    expect([r4(d.scores.A), r4(d.scores.B), r4(d.scores.none), d.suggested, r4(d.margin), d.words, r4(d.contributions[0].push)])
      .toEqual([-3.7095, -4.1352, -4.8081, 'A', 0.4257, ['alpha'], 0.7621]);
  });

  test('"omega": no known word -> NO trade (the prior alone, A tied with none, is never a suggestion)', () => {
    const d = predictDetailed(m, 'omega');
    expect([r4(d.scores.A), r4(d.scores.none)]).toEqual([-0.9163, -0.9163]); // only the priors
    expect(d).toMatchObject({ suggested: null, ranked: [], words: [], margin: null, reason: 'no_known_word' });
    expect(predict(m, '')).toEqual({ suggested: null, ranked: [], words: [] });
  });

  test('the 8A hand-worked numbers are unchanged (fan leak, pipe, tap fan)', () => {
    const a = toy();
    expect(predictDetailed(a, 'fan leak')).toMatchObject({ suggested: 'A', words: ['fan'], reason: null });
    expect(r4(predictDetailed(a, 'pipe').margin)).toBe(0.2513);
    expect(r4(predictDetailed(a, 'tap fan').scores.A)).toBe(-1.5041);
  });

  test('checkModel: a category model may hold "none"; unknown labels and "none" in a task-type model are refused', () => {
    const cat = train([{ text: 'alpha', label: 'none' }, { text: 'beta', label: 'plumbing_sanitary' }], { minDf: 1 });
    expect(cat.labels).toEqual(['plumbing_sanitary', 'none']); // taxonomy order, then none
    expect(checkModel(cat)).toBe(cat);
    const forged = (labels, label = 'category') => {
      const { modelId, ...rest } = { ...cat, label, labels, logPrior: Object.fromEntries(labels.map((c) => [c, -1])), logLikelihood: Object.fromEntries(labels.map((c) => [c, cat.logLikelihood.none])) };
      return { ...rest, modelId: modelIdOf(rest) };
    };
    expect(() => checkModel(forged(['plumbing', 'none']))).toThrow(/a category model cannot hold the label "plumbing"/);
    expect(() => checkModel(forged(['install', 'none'], 'task_type'))).toThrow(/a task_type model cannot hold the label "none"/);
    expect(() => train([{ text: 'alpha', label: 'none' }], { label: 'task_type', minDf: 1 })).toThrow(/unknown label "none"/);
  });
});

describe('the analyzer when the classifier gives no trade (D3)', () => {
  // A category model with the class none, from placeholder texts; trade words come from the taxonomy itself.
  const plumber = SKILLS.find((s) => s.id === 'plumb_general').strong[0];
  const model = train([
    { text: 'synthetic test text one', label: 'none' },
    { text: 'synthetic test text two', label: 'none' },
    { text: `${plumber} placeholder`, label: 'plumbing_sanitary' },
    { text: `${plumber} placeholder word`, label: 'plumbing_sanitary' },
  ], { minDf: 1, trainedOn: { file: 'fixture', synthetic: true } });
  const named = (m) => ({ method: m, methodName: expect.any(String), versions: expect.objectContaining({ model: model.modelId }) });

  test.each(['nb', 'hybrid'])('%s: top class none -> exactly the rules\' "no trade" output (notes and missing kept)', (method) => {
    const text = 'synthetic test text three';
    const rules = analyzeJob(text, { now: NOW });
    expect(rules.category.suggested).toBeNull();
    const out = analyzeJob(text, { now: NOW, method, model });
    expect(out).toEqual({ ...rules, ...named(method) });
    expect(out.notes).toContain('no_trade_words');
    expect(out.missing).toContain('category');
    expect(out.category).toMatchObject({ suggested: null, source: null, words: [] });
  });

  test.each(['nb', 'hybrid'])('%s: no known word -> exactly the rules\' "no trade" output', (method) => {
    const out = analyzeJob('zzz qqq', { now: NOW, method, model });
    expect(out).toEqual({ ...analyzeJob('zzz qqq', { now: NOW }), ...named(method) });
  });

  test('nb: the rules find a trade but the classifier says none -> no trade, no skills, category is missing', () => {
    const text = `${plumber} synthetic test text`;
    expect(analyzeJob(text, { now: NOW }).category.suggested).toBe('plumbing_sanitary');
    const out = analyzeJob(text, { now: NOW, method: 'nb', model });
    expect(out.category).toEqual({ suggested: null, tie: false, ranked: [], matched: [], source: null, words: [] });
    expect(out.skills).toEqual([]);
    expect(out.taskType.fromCategory).toBe(false);
    expect(out.missing).toContain('category');
    // the hybrid keeps the rules' trade
    expect(analyzeJob(text, { now: NOW, method: 'hybrid', model }).category).toMatchObject({ suggested: 'plumbing_sanitary', source: 'rules' });
  });
});

describe('the hybrid never loses a trade of the rules (property tests)', () => {
  // The 8A SYNTHETIC script-test file (never reported): a model with the class none from its development split.
  const data = loadJobDataset(join(process.cwd(), 'evaluation', 'job-analysis', 'dataset.synthetic.all.csv'));
  const split = stratifiedSplit(data.items);
  const dev = new Set(split.dev);
  const model = train(examplesFor(data.items.filter((it) => dev.has(it.id)), 'category'), { minDf: 2 });
  // Random texts: 1-5 words drawn (seeded) from the file's own words, the taxonomy's terms and placeholders.
  const pool = [...new Set([...data.items.flatMap((it) => it.text.split(/\s+/)), ...SKILLS.flatMap((s) => [...s.strong, ...s.weak]), 'alpha', 'zzz'])].sort();
  const rand = seededRandom(20261124);
  const texts = Array.from({ length: 400 }, () => Array.from({ length: 1 + Math.floor(rand() * 5) }, () => pool[Math.floor(rand() * pool.length)]).join(' '));

  test('model with the class none; whenever the rules give a trade, the hybrid gives the same trade', () => {
    expect(model.labels).toContain('none');
    let withTrade = 0;
    for (const t of texts) {
      const rules = analyzeJob(t, { now: NOW });
      const hybrid = analyzeJob(t, { now: NOW, method: 'hybrid', model });
      if (rules.category.suggested !== null) {
        withTrade += 1;
        expect(hybrid.category).toMatchObject({ suggested: rules.category.suggested, source: 'rules' });
      } else if (hybrid.category.suggested === null) expect(hybrid.category.source).toBeNull();
    }
    expect(withTrade).toBeGreaterThan(100); // the property was really exercised
  });

  test('on the fixture, and on any random labels of the random texts, the hybrid\'s trade accuracy is never below the rules\'', () => {
    const acc = (items, method) => items.filter((it) => analyzeJob(it.text, { now: NOW, method, model }).category.suggested === it.gold).length / items.length;
    const testItems = data.items.filter((it) => !dev.has(it.id) && it.gold.category !== 'none').map((it) => ({ text: it.text, gold: it.gold.category }));
    expect(acc(testItems, 'hybrid')).toBeGreaterThanOrEqual(acc(testItems, 'rules'));
    for (let round = 0; round < 5; round += 1) {
      const labelled = texts.map((text) => ({ text, gold: CATEGORY_IDS[Math.floor(rand() * CATEGORY_IDS.length)] }));
      expect(acc(labelled, 'hybrid')).toBeGreaterThanOrEqual(acc(labelled, 'rules'));
    }
  });
});

describe('the model object', () => {
  test('format, sorted vocabulary, file NAME only, a modelId from the content', () => {
    const m = train(TOY, { label: 'toy', labels: ['A', 'B'], minDf: 1, trainedOn: { file: 'dev.synthetic.csv', sha256: 'ab'.repeat(32), synthetic: true } });
    expect(Object.keys(m)).toEqual(['kind', 'formatVersion', 'label', 'labels', 'params', 'vocab', 'logPrior', 'logLikelihood', 'trainedOn', 'tokenizer', 'modelId']);
    expect(m.kind).toBe('dlm-job-nb');
    expect(m.vocab).toEqual([...m.vocab].sort());
    expect(m.trainedOn).toEqual({ file: 'dev.synthetic.csv', sha256: 'ab'.repeat(32), items: 3, synthetic: true });
    expect(m.tokenizer).toMatchObject({ variants: true });
    const { modelId, ...rest } = m;
    expect(modelId).toBe(modelIdOf(rest));
    expect(modelId).toMatch(/^[0-9a-f]{12}$/);
    expect(checkModel(m)).toBe(m);
  });

  test('a changed model file is refused (the modelId no longer matches)', () => {
    const m = toy();
    expect(() => checkModel({ ...m, labels: ['B', 'A'] })).toThrow(/modelId/);
    expect(() => checkModel({ kind: 'other' })).toThrow(/valid/);
    expect(() => checkModel(null)).toThrow();
  });

  test('the file writer refuses minDf < 2 (privacy)', () => {
    expect(() => checkModelForDisk(toy(1))).toThrow(/minDf/);
    expect(checkModelForDisk(toy(2)).params.minDf).toBe(2);
  });

  test('bad training input is refused with a clear message', () => {
    expect(() => train([])).toThrow(/no training items/);
    expect(() => train(TOY, { labels: ['A'], label: 'toy' })).toThrow(/unknown label/);
    expect(() => train(TOY, { labels: ['A', 'B'], alpha: 0 })).toThrow(/alpha/);
    expect(() => train(TOY, { labels: ['A', 'B'], ngram: 3 })).toThrow(/ngram/);
    expect(() => train(TOY, { labels: ['A', 'B'], minDf: 0 })).toThrow(/minDf/);
  });

  test('labels without training documents cannot be predicted and are reported', () => {
    const m = train([{ text: 'AC service', label: 'ac_appliance_repair' }, { text: 'plumber chahiye', label: 'plumbing_sanitary' }], { minDf: 1 });
    expect(m.labels).toEqual(['plumbing_sanitary', 'ac_appliance_repair']); // taxonomy order
    // The category labels end with the class "none"
    expect(labelsWithoutData(m)).toEqual([...CATEGORY_IDS, 'none'].filter((c) => !m.labels.includes(c)));
  });
});

describe('properties (6.5)', () => {
  const ITEMS = [
    { text: 'AC ki service karwani hai', label: 'ac_appliance_repair' },
    { text: 'AC thanda nahi kar raha', label: 'ac_appliance_repair' },
    { text: 'fridge kharab hai', label: 'ac_appliance_repair' },
    { text: 'nalka tapak raha hai', label: 'plumbing_sanitary' },
    { text: 'pani nahi aa raha tanki', label: 'plumbing_sanitary' },
    { text: 'geyser lagwana hai 2000 rupay', label: 'plumbing_sanitary' },
    { text: 'pankha nahi chal raha', label: 'electrical_solar' },
    { text: 'wiring karwani hai 15000 tak', label: 'electrical_solar' },
  ];
  test('shuffling the training items never changes the model (byte-identical)', () => {
    const a = JSON.stringify(train(ITEMS, { minDf: 1, ngram: 2 }));
    const shuffled = [ITEMS[5], ITEMS[2], ITEMS[7], ITEMS[0], ITEMS[3], ITEMS[6], ITEMS[1], ITEMS[4]];
    expect(JSON.stringify(train(shuffled, { minDf: 1, ngram: 2 }))).toBe(a);
  });

  test('an empty or all-unknown text gets NO label (the prior alone is never a suggestion)', () => {
    const m = train(ITEMS, { minDf: 1 });
    // priors: AC 3, plumbing 3, electrical 2 . The prior alone never decides: a text with no word of the vocabulary gets no suggestion
    expect(predict(m, '')).toEqual({ suggested: null, ranked: [], words: [] });
    expect(predict(m, 'zzz qqq')).toEqual({ suggested: null, ranked: [], words: [] });
    expect(predictDetailed(m, 'zzz qqq')).toMatchObject({ reason: 'no_known_word', margin: null });
    expect(predict(m, '').words).toEqual([]);
  });

  test('adding a training document of class c never lowers P(c)', () => {
    const before = Math.exp(train(ITEMS, { minDf: 1 }).logPrior.electrical_solar);
    const after = Math.exp(train([...ITEMS, { text: 'switch board', label: 'electrical_solar' }], { minDf: 1 }).logPrior.electrical_solar);
    expect(after).toBeGreaterThanOrEqual(before);
  });

  test('no feature with 3 or more digits is ever in the model', () => {
    const m = train(ITEMS, { minDf: 1, ngram: 2 });
    expect(m.vocab.some((f) => /\d{3,}/.test(f))).toBe(false);
    expect(JSON.stringify(m.vocab)).not.toMatch(/2000|15000/);
    expect(features('AC 1.5 ton 2000 rupay', { ngram: 2 })).toEqual(['ac', '1', '5', 'ton', 'rupay', 'ac 1', '1 5', '5 ton']);
  });

  test('bigrams with ngram = 2; the spelling variants follow the model', () => {
    expect(features('pani nhi aa', { ngram: 2 })).toEqual(['pani', 'nahi', 'aa', 'pani nahi', 'nahi aa']);
    expect(features('pani nhi', { variants: false })).toEqual(['pani', 'nhi']);
    const m = train(ITEMS, { minDf: 1, variants: false });
    expect(m.tokenizer.variants).toBe(false);
  });

  test('predict shows no number; ranked holds at most three labels; words at most five', () => {
    const m = train(ITEMS, { minDf: 1 });
    const p = predict(m, 'AC ki service aur fridge thanda nahi');
    expect(Object.keys(p)).toEqual(['suggested', 'ranked', 'words']);
    expect(p.ranked.length).toBeLessThanOrEqual(3);
    expect(p.words.length).toBeLessThanOrEqual(5);
    expect(JSON.stringify(p)).not.toMatch(/\d/);
  });

  test('a model with one label has no runner-up: no words, no margin', () => {
    const m = train([{ text: 'AC service', label: 'ac_appliance_repair' }], { minDf: 1 });
    expect(predictDetailed(m, 'AC service')).toMatchObject({ suggested: 'ac_appliance_repair', words: [], margin: null });
  });
});

describe('the hybrid (6.4)', () => {
  // A SYNTHETIC fixture model, built here; nothing synthetic is imported by live code.
  const model = train([
    { text: 'mera kamra theek karna', label: 'home_maintenance' },
    { text: 'ghar mein chhota kaam theek karna', label: 'home_maintenance' },
    { text: 'nalka tapak raha', label: 'plumbing_sanitary' },
    { text: 'pani tapak raha', label: 'plumbing_sanitary' },
    { text: 'bijli ka kaam', label: 'electrical_solar' },
  ], { minDf: 1, trainedOn: { file: 'fixture', synthetic: true } });

  test('the rules give a trade -> the hybrid keeps it (source rules)', () => {
    const h = analyzeJob('Bathroom ka nalka tapak raha hai, plumber chahiye', { now: NOW, method: 'hybrid', model });
    expect(h.category).toMatchObject({ suggested: 'plumbing_sanitary', source: 'rules' });
    expect(h.method).toBe('hybrid');
    expect(h.versions.model).toBe(model.modelId);
  });

  test('the rules give nothing -> the classifier decides (source nb, with its words); the rules keep the rest', () => {
    const text = 'kal subah mera kamra theek karna hai, Lahore';
    expect(analyzeJob(text, { now: NOW }).category.suggested).toBeNull();
    const h = analyzeJob(text, { now: NOW, method: 'hybrid', model });
    expect(h.category).toMatchObject({ suggested: 'home_maintenance', tie: false, source: 'nb', matched: [] });
    expect(h.category.words.length).toBeGreaterThan(0);
    expect(h.city.suggested).toBe('Lahore');
    expect(h.when.suggested).toBe('tomorrow');
    expect(h.notes).not.toContain('no_trade_words');
    expect(h.missing).toEqual(['area']);
  });

  test('a tie of the rules -> the classifier decides; only the rules\' skills of that trade are kept', () => {
    const text = 'electrician aur plumber, nalka tapak raha';
    const rules = analyzeJob('electrician aur plumber', { now: NOW });
    expect(rules.category.tie).toBe(true);
    // No word of this text is in the model's vocabulary, so the classifier gives
    // no trade and the hybrid gives the rules' tie output (until 8A the prior decided)
    const none = analyzeJob('electrician aur plumber', { now: NOW, method: 'hybrid', model });
    expect(none).toEqual({ ...rules, method: 'hybrid', methodName: none.methodName, versions: { ...rules.versions, model: model.modelId } });
    // with one word the model knows (taken from its vocabulary; the rules' tie stays) the classifier decides
    const word = model.vocab.find((w) => analyzeJob(`electrician aur plumber ${w}`, { now: NOW }).category.tie);
    const h = analyzeJob(`electrician aur plumber ${word}`, { now: NOW, method: 'hybrid', model });
    expect(h.category.source).toBe('nb');
    expect(h.skills.every((s) => s.category === h.category.suggested)).toBe(true);
    expect(h.notes).not.toContain('category_tie');
    expect(analyzeJob(text, { now: NOW, method: 'hybrid', model }).category.source).toBe('rules');
  });

  test('method nb: always the classifier\'s trade, same output shape', () => {
    const n = analyzeJob('Bathroom ka nalka tapak raha hai', { now: NOW, method: 'nb', model });
    expect(n.category.source).toBe('nb');
    expect(Object.keys(n)).toEqual(Object.keys(analyzeJob('x', { now: NOW })));
    expect(JSON.stringify(n)).not.toMatch(/score|probab|confiden|%/i);
  });

  test('a task-type model is not a category model', () => {
    const task = train([{ text: 'AC lagana', label: 'install' }], { label: 'task_type', minDf: 1 });
    expect(() => analyzeJob('AC', { now: NOW, method: 'hybrid', model: task })).toThrow(/category model/);
  });
});

describe('the production loader check (6.6)', () => {
  const synthetic = train([{ text: 'AC service', label: 'ac_appliance_repair' }, { text: 'plumber', label: 'plumbing_sanitary' }], { minDf: 1, trainedOn: { file: 'x.synthetic.csv', synthetic: true } });
  const real = train([{ text: 'AC service', label: 'ac_appliance_repair' }, { text: 'plumber', label: 'plumbing_sanitary' }], { minDf: 1, trainedOn: { file: 'dev.csv', synthetic: false } });

  test('in production a model trained on synthetic data is refused: rules, one log line without text', () => {
    const log = vi.fn();
    expect(chooseLiveAnalyzer({ method: 'hybrid', model: synthetic, env: 'production', log })).toEqual({ method: 'rules', model: null, fallback: 'synthetic_model' });
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toMatch(/synthetic/);
    expect(log.mock.calls[0][0]).not.toMatch(/AC service|plumber/);
  });

  test('outside production, or with a real model, the chosen method is used', () => {
    expect(chooseLiveAnalyzer({ method: 'hybrid', model: synthetic, env: 'test', log: vi.fn() })).toMatchObject({ method: 'hybrid', fallback: null });
    expect(chooseLiveAnalyzer({ method: 'nb', model: real, env: 'production', log: vi.fn() })).toMatchObject({ method: 'nb', fallback: null });
  });

  test('no model or a broken model -> rules', () => {
    expect(chooseLiveAnalyzer({ method: 'nb', model: null, log: vi.fn() }).fallback).toBe('no_model');
    expect(chooseLiveAnalyzer({ method: 'nb', model: { ...real, vocab: ['x'] }, log: vi.fn() }).fallback).toBe('invalid_model');
    expect(chooseLiveAnalyzer({ method: 'rules', log: vi.fn() })).toEqual({ method: 'rules', model: null, fallback: null });
  });

  describe('the benchmark switch, every combination', () => {
    const benchmark = train([{ text: 'AC service', label: 'ac_appliance_repair' }, { text: 'plumber', label: 'plumbing_sanitary' }], { minDf: 1, trainedOn: { file: 'dev.benchmark.csv', synthetic: true, benchmark: true } });
    const models = { real, synthetic, benchmark };
    const rows = [];
    for (const env of ['test', 'development', 'production']) {
      for (const kind of ['real', 'synthetic', 'benchmark']) {
        for (const allowBenchmark of [false, true]) {
          for (const method of ['rules', 'nb', 'hybrid']) {
            let expected = method === 'rules' ? { method: 'rules', fallback: null } : { method, fallback: null };
            if (method !== 'rules' && env === 'production' && kind === 'synthetic') expected = { method: 'rules', fallback: 'synthetic_model' };
            if (method !== 'rules' && env === 'production' && kind === 'benchmark' && !allowBenchmark) expected = { method: 'rules', fallback: 'benchmark_model_not_allowed' };
            rows.push([env, kind, allowBenchmark, method, expected]);
          }
        }
      }
    }
    test.each(rows)('%s, %s model, switch %s, method %s', (env, kind, allowBenchmark, method, expected) => {
      const log = vi.fn();
      const got = chooseLiveAnalyzer({ method, model: models[kind], env, allowBenchmark, log });
      expect(got).toMatchObject(expected);
      expect(got.model).toBe(expected.method === 'rules' ? null : models[kind]);
      expect(log).toHaveBeenCalledTimes(expected.fallback ? 1 : 0);
      if (expected.fallback) expect(log.mock.calls[0][0]).not.toMatch(/AC service|plumber/); // never any text
    });

    test('the switch is on and the live method is the gated hybrid; with the switch off a benchmark model is still refused', async () => {
      const config = await import('../../config/jobAnalyzer.js');
      expect([config.ALLOW_BENCHMARK_MODEL, config.LIVE_METHOD, config.LIVE_MODEL.modelId]).toEqual([true, 'hybrid_gated', 'a6f9922d0660']);
      const log = vi.fn();
      expect(chooseLiveAnalyzer({ method: 'hybrid', model: benchmark, env: 'production', allowBenchmark: false, log })).toEqual({ method: 'rules', model: null, fallback: 'benchmark_model_not_allowed' });
      expect(log.mock.calls[0][0]).toMatch(/synthetic benchmark and the benchmark switch is off/);
    });
  });

  test('the live analyzer: the gated hybrid with the generated model', () => {
    expect(liveAnalyzer()).toMatchObject({ method: 'hybrid_gated', fallback: null });
    expect(liveAnalyzer().model.modelId).toBe('a6f9922d0660');
    expect(analyzeLive('AC service', NOW)).toMatchObject({ method: 'hybrid_gated', versions: { model: 'a6f9922d0660' } });
  });
});

describe('npm run jobs:try -- "..." --model <file>: also the classifier and the hybrid', () => {
  test('a synthetic fixture model is shown with the SYNTHETIC warning; a broken file is refused', async () => {
    const { mkdtempSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { execFileSync, spawnSync } = await import('node:child_process');
    const dir = mkdtempSync(join(tmpdir(), 'dlm-try-'));
    const file = join(dir, 'fixture.synthetic.json');
    writeFileSync(file, JSON.stringify(train([
      { text: 'mera kamra theek karna', label: 'home_maintenance' }, { text: 'chhota kaam theek karna', label: 'home_maintenance' },
      { text: 'nalka tapak raha', label: 'plumbing_sanitary' }, { text: 'pani tapak raha', label: 'plumbing_sanitary' },
    ], { minDf: 1, trainedOn: { file: 'fixture', synthetic: true } })));
    const out = execFileSync(process.execPath, ['scripts/jobsTry.js', 'mera kamra theek karna hai', '--model', file, '--now', '2026-11-24T10:00:00+05:00'], { encoding: 'utf8' });
    expect(out).toMatch(/SYNTHETIC/);
    expect(out).toMatch(/Naive Bayes/);
    expect(out).toMatch(/Hybrid[\s\S]*trade \(category\)\s+home_maintenance/);
    writeFileSync(file, '{"kind":"other"}');
    const bad = spawnSync(process.execPath, ['scripts/jobsTry.js', 'AC', '--model', file], { encoding: 'utf8' });
    expect(bad.status).toBe(1);
    expect(bad.stderr).toMatch(/Could not use the model/);
  });
});
