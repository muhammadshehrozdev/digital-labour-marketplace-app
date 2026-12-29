// Training of the team's own model for claims. The DEVELOPMENT statements only.
//   npm run claims:train          cross-validation, choice, training; writes models/claims-<id>.json and models/choice.json
// Deterministic: full-batch steps from zero, no random numbers except the fixed seed of the folds. The same data gives the same file.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CLAIMS, CLAIM_KINDS } from '../../config/claims.js';
import { CLAIM_MODEL_FORMAT, CLAIM_MODEL_KIND, claimFeatures, claimModelIdOf, modelScores, vectorOf } from '../../services/dispute/claims/model.js';
import { predictDetailed, train as trainNb } from '../../services/jobAnalyzer/naiveBayes.js';
import { shuffle } from '../job-analysis/groups.js';
import { prf, seededRandom } from '../skill-extraction/metrics.js';
import { FILES, HERE, parseStatements } from './dataset.js';

export const SETTINGS = Object.freeze({ steps: 300, rate: 4, momentum: 0.9, lambda: 0.0001, minDf: 3, keep: 1000 });
export const FOLDS = Object.freeze({ count: 5, seed: 20261227 });
export const THRESHOLDS = Object.freeze([0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7]);
export const CANDIDATES = Object.freeze(['nb', 'words', 'letters', 'all']); // the smaller ones first
export const CLOSE = 0.01;
const round = (x) => Math.round(x * 1000) / 1000 || 0;

// One logistic regression with L2 and balanced classes. x: for each statement the arrays of its feature numbers and values.
function fit(x, y, size, { steps, rate, momentum, lambda }) {
  const yes = y.reduce((s, v) => s + v, 0);
  const w = new Float64Array(size); const v = new Float64Array(size); const g = new Float64Array(size);
  if (yes === 0) return { bias: -20, w };
  const weight = [y.length / (2 * Math.max(1, y.length - yes)), y.length / (2 * yes)];
  let bias = 0; let vb = 0;
  for (let step = 0; step < steps; step += 1) {
    g.fill(0);
    let gb = 0;
    for (let n = 0; n < x.length; n += 1) {
      const { at, value } = x[n];
      let z = bias;
      for (let k = 0; k < at.length; k += 1) z += w[at[k]] * value[k];
      const d = (weight[y[n]] * (1 / (1 + Math.exp(-z)) - y[n])) / x.length;
      for (let k = 0; k < at.length; k += 1) g[at[k]] += d * value[k];
      gb += d;
    }
    for (let i = 0; i < size; i += 1) { v[i] = momentum * v[i] - rate * (g[i] + lambda * w[i]); w[i] += v[i]; }
    vb = momentum * vb - rate * gb;
    bias += vb;
  }
  return { bias, w };
}

// items: [{ id, text, kinds }] -> the model as it is written to the file
export function trainModel(items, { set = 'all', threshold = 0.5, trainedOn = {}, ...settings } = {}) {
  const s = { ...SETTINGS, ...settings };
  const sorted = [...items].sort((a, b) => (a.id < b.id ? -1 : 1));
  const texts = sorted.map((it) => claimFeatures(it.text, { set }));
  const df = new Map();
  for (const list of texts) for (const f of new Set(list)) df.set(f, (df.get(f) ?? 0) + 1);
  const all = [...df.keys()].filter((f) => df.get(f) >= s.minDf).sort();
  const idfOf = (f) => Math.log((1 + sorted.length) / (1 + df.get(f))) + 1;
  const index = new Map(all.map((f, i) => [f, i]));
  const idf = all.map(idfOf);
  const x = texts.map((list) => { const m = vectorOf(list, index, idf); return { at: Int32Array.from(m.keys()), value: Float64Array.from(m.values()) }; });
  const raw = Object.fromEntries(CLAIM_KINDS.map((kind) => {
    const { bias, w } = fit(x, sorted.map((it) => (it.kinds.includes(kind) ? 1 : 0)), all.length, s);
    const strongest = [...w.keys()].filter((i) => round(w[i]) !== 0).sort((a, b) => Math.abs(w[b]) - Math.abs(w[a]) || a - b).slice(0, s.keep);
    return [kind, { bias: round(bias), kept: strongest.map((i) => [all[i], round(w[i])]) }];
  }));
  const vocab = [...new Set(CLAIM_KINDS.flatMap((k) => raw[k].kept.map(([f]) => f)))].sort();
  const place = new Map(vocab.map((f, i) => [f, i]));
  const model = {
    kind: CLAIM_MODEL_KIND, formatVersion: CLAIM_MODEL_FORMAT, set, threshold, params: s, vocab, idf: vocab.map((f) => round(idfOf(f))),
    bias: Object.fromEntries(CLAIM_KINDS.map((k) => [k, raw[k].bias])),
    weights: Object.fromEntries(CLAIM_KINDS.map((k) => [k, raw[k].kept.map(([f, w]) => [place.get(f), w]).sort((a, b) => a[0] - b[0])])),
    trainedOn: { file: trainedOn.file ?? null, sha256: trainedOn.sha256 ?? null, statements: sorted.length, synthetic: true },
  };
  return { ...model, modelId: claimModelIdOf(model) };
}

// ---- cross-validation, grouped by case ----
export function foldsBySituation(items, count = FOLDS.count, seed = FOLDS.seed) {
  const cases = shuffle([...new Set(items.map((it) => it.situation))].sort(), seededRandom(seed));
  return Array.from({ length: count }, (_, f) => new Set(cases.filter((_c, i) => i % count === f)));
}
function scorerFor(candidate, items, settings) {
  if (candidate !== 'nb') { const model = trainModel(items, { ...settings, set: candidate }); return { score: (text) => modelScores(model, text), size: JSON.stringify(model).length }; }
  const models = Object.fromEntries(CLAIM_KINDS.map((k) => [k, trainNb(items.map((it) => ({ text: it.text, label: it.kinds.includes(k) ? 'yes' : 'no' })), { label: 'claim', labels: ['no', 'yes'], minDf: 3 })]));
  const score = (text) => Object.fromEntries(CLAIM_KINDS.map((k) => { const s = predictDetailed(models[k], text).scores; return [k, s.yes === undefined ? 0 : 1 / (1 + Math.exp(s.no - s.yes))]; }));
  return { score, size: JSON.stringify(models).length };
}
// The contrary of a claim that is not about money cannot be true too: the stronger one stays (as in the finished method).
export function kindsAbove(scores, threshold) {
  return CLAIM_KINDS.filter((k) => {
    const other = CLAIMS[k].opposite;
    return scores[k] >= threshold && !(other && CLAIMS[k].value === null && scores[other] >= threshold && (scores[other] > scores[k] || (scores[other] === scores[k] && CLAIM_KINDS.indexOf(other) < CLAIM_KINDS.indexOf(k))));
  });
}
export function macroF1(rows, threshold) {
  const f1 = CLAIM_KINDS.flatMap((k) => {
    let [tp, fp, fn] = [0, 0, 0];
    for (const { kinds, scores } of rows) { const said = kinds.includes(k); const got = kindsAbove(scores, threshold).includes(k); if (said && got) tp += 1; else if (got) fp += 1; else if (said) fn += 1; }
    return tp + fn ? [prf({ tp, fp, fn }).f1] : [];
  });
  return f1.reduce((a, b) => a + b, 0) / f1.length;
}
export const chooseThreshold = (list) => [...list].sort((a, b) => b.macroF1 - a.macroF1 || a.threshold - b.threshold)[0].threshold;
export function chooseCandidate(list) {
  const best = Math.max(...list.map((c) => c.macroF1));
  return list.filter((c) => c.macroF1 >= best - CLOSE).sort((a, b) => a.size - b.size)[0].id;
}
export function crossValidate(items, candidate, settings = {}) {
  const rows = []; let size = 0;
  for (const fold of foldsBySituation(items)) {
    const scorer = scorerFor(candidate, items.filter((it) => !fold.has(it.situation)), settings);
    size = Math.max(size, scorer.size);
    for (const it of items) if (fold.has(it.situation)) rows.push({ kinds: it.kinds, scores: scorer.score(it.text) });
  }
  const thresholds = THRESHOLDS.map((threshold) => ({ threshold, macroF1: macroF1(rows, threshold) }));
  const threshold = chooseThreshold(thresholds);
  return { id: candidate, size, threshold, macroF1: thresholds.find((t) => t.threshold === threshold).macroF1, thresholds: thresholds.map((t) => ({ ...t, macroF1: round(t.macroF1) })) };
}

// ---- the program ----
export function loadDevelopment() {
  const csv = readFileSync(FILES.dev, 'utf8');
  const wanted = new Set(JSON.parse(readFileSync(FILES.split, 'utf8')).dev);
  const cases = new Map(JSON.parse(readFileSync(FILES.situations, 'utf8')).situations.filter((s) => wanted.has(s.id)).map((s) => [s.id, s]));
  const rows = parseStatements(csv);
  if (rows.some((r) => !cases.has(r.situation))) throw new Error('data/dev.csv holds a statement that is not in the development part of the split');
  const items = rows.map((r) => ({ id: r.id, situation: r.situation, by: r.by, script: r.script, text: r.text, person: cases.get(r.situation).people[r.by], facts: cases.get(r.situation).facts }));
  return { items: items.map((it) => ({ ...it, kinds: it.person.claims.map((c) => c.kind) })), sha256: createHash('sha256').update(csv).digest('hex') };
}
function main() {
  const { items, sha256 } = loadDevelopment();
  const results = CANDIDATES.map((c) => { const r = crossValidate(items, c); console.log(`${c.padEnd(8)} macro F1 ${r.macroF1.toFixed(3)} at ${r.threshold}, ${Math.round(r.size / 1024)} KB`); return r; });
  const chosen = results.find((r) => r.id === chooseCandidate(results));
  if (chosen.id === 'nb') throw new Error('the naive Bayes candidate was chosen: the model file cannot hold it yet');
  const model = trainModel(items, { set: chosen.id, threshold: chosen.threshold, trainedOn: { file: basename(FILES.dev), sha256 } });
  mkdirSync(join(HERE, 'models'), { recursive: true });
  const file = `claims-${model.modelId}.json`;
  writeFileSync(join(HERE, 'models', file), `${JSON.stringify(model)}\n`);
  writeFileSync(join(HERE, 'models', 'choice.json'), `${JSON.stringify({ note: 'SYNTHETIC development statements, 5-fold cross-validation grouped by case. Not a result of the test.', chosen: chosen.id, threshold: chosen.threshold, file, folds: FOLDS, settings: SETTINGS, candidates: results.map((r) => ({ ...r, macroF1: round(r.macroF1) })) }, null, 2)}\n`);
  console.log(`chosen: ${chosen.id}, threshold ${chosen.threshold}, models/${file}, ${Math.round(JSON.stringify(model).length / 1024)} KB`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
