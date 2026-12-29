// Training of the second reader: the candidates, the threshold and the choice, all by the rules of the protocol.
//   npm run claims:train-second-reader     10-fold cross-validation by case, choice, training; writes config/claimModel.generated.js
//                                          and results/development.json (ids and counts, never a text)
// Deterministic: full-batch steps from zero, no random number except the fixed seed of the folds. The same data gives the same file.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { CLAIMS, CLAIM_KINDS } from '../../../config/claims.js';
import { SECOND_READER } from '../../../config/secondReader.js';
import { readAmounts } from '../../../services/dispute/claims/amounts.js';
import { findClaims } from '../../../services/dispute/claims/find.js';
import { checkClaimModel, findByModel, modelScores, vectorOf } from '../../../services/dispute/claims/model.js';
import { READER_FORMAT, READER_KIND, READER_SETS, SCALE, chooseQuestions, readWith, readerFeatures, readerModelIdOf, readerWords, readyModel, settledKinds, takenAmounts } from '../../../services/dispute/claims/secondReader.js';
import { shuffle } from '../../job-analysis/groups.js';
import { seededRandom } from '../../skill-extraction/metrics.js';
import { MODEL_FILE } from '../config.js';
import { FILES as OLD_FILES, HERE as CLAIMS_DIR } from '../dataset.js';
import { foldsBySituation } from '../train.js';
import { HERE, NAMES, TRAINING_DIR, loadAll } from './data.js';
import { chooseCandidate, chooseThreshold, intervals, measure, strongest } from './metrics.js';

export const SETTINGS = Object.freeze({ steps: 300, rate: 4, momentum: 0.9, lambda: 0.0001, minDf: 3, keep: 2000 });
export const FOLDS = Object.freeze({ count: 10, seed: 20261228 });
export const THRESHOLDS = Object.freeze(Array.from({ length: 99 }, (_, i) => (i + 1) / 100));
export const MODEL_OUT = resolve(HERE, '../../../config/claimModel.generated.js');
export const DEVELOPMENT_FILE = join(HERE, 'results', 'development.json');

// ---- one training ----
// One logistic regression with L2 and balanced classes. The features of statement n are at[from[n] .. from[n + 1]).
function fit({ from, at, value }, y, size, { steps, rate, momentum, lambda }) {
  const n = y.length;
  const yes = y.reduce((s, v) => s + v, 0);
  const w = new Float64Array(size);
  if (yes === 0) return { bias: -20, w };
  const v = new Float64Array(size); const g = new Float64Array(size);
  const weight = [n / (2 * Math.max(1, n - yes)), n / (2 * yes)];
  let bias = 0; let vb = 0;
  for (let step = 0; step < steps; step += 1) {
    g.fill(0);
    let gb = 0;
    for (let r = 0; r < n; r += 1) {
      let z = bias;
      for (let k = from[r]; k < from[r + 1]; k += 1) z += w[at[k]] * value[k];
      const d = (weight[y[r]] * (1 / (1 + Math.exp(-z)) - y[r])) / n;
      for (let k = from[r]; k < from[r + 1]; k += 1) g[at[k]] += d * value[k];
      gb += d;
    }
    for (let i = 0; i < size; i += 1) { v[i] = momentum * v[i] - rate * (g[i] + lambda * w[i]); w[i] += v[i]; }
    vb = momentum * vb - rate * gb;
    bias += vb;
  }
  return { bias, w };
}
const whole = (x) => Math.round(x * SCALE) || 0;

// items: [{ id, text, kinds }] -> the model as it stands in the file
export function trainReader(items, { set = 'pairs', threshold = 0.5, trainedOn = {}, ...settings } = {}) {
  const s = { ...SETTINGS, ...settings };
  const sorted = [...items].sort((a, b) => (a.id < b.id ? -1 : 1));
  const words = sorted.map((it) => readerWords(it.text));
  const texts = words.map((list) => readerFeatures(list, set).map(([f]) => f));
  const often = (lists) => { const df = new Map(); for (const list of lists) for (const f of new Set(list)) df.set(f, (df.get(f) ?? 0) + 1); return df; };
  const enough = (df) => [...df.keys()].filter((f) => df.get(f) >= s.minDf).sort();
  const df = often(texts);
  const all = enough(df);
  const idf = all.map((f) => whole(Math.log((1 + sorted.length) / (1 + df.get(f))) + 1));
  const index = new Map(all.map((f, i) => [f, i]));
  const vectors = texts.map((list) => vectorOf(list, index, idf.map((x) => x / SCALE)));
  const from = new Int32Array(vectors.length + 1);
  vectors.forEach((x, i) => { from[i + 1] = from[i] + x.size; });
  const x = { from, at: Int32Array.from(vectors.flatMap((m) => [...m.keys()])), value: Float64Array.from(vectors.flatMap((m) => [...m.values()])) };
  const raw = Object.fromEntries(CLAIM_KINDS.map((kind) => {
    const { bias, w } = fit(x, sorted.map((it) => (it.kinds.includes(kind) ? 1 : 0)), all.length, s);
    const kept = [...w.keys()].filter((i) => whole(w[i]) !== 0).sort((a, b) => Math.abs(w[b]) - Math.abs(w[a]) || a - b).slice(0, s.keep);
    return [kind, { bias: whole(bias), kept: kept.map((i) => [i, whole(w[i])]) }];
  }));
  const vocab = [...new Set(CLAIM_KINDS.flatMap((k) => raw[k].kept.map(([i]) => i)))].sort((a, b) => a - b);
  const place = new Map(vocab.map((i, n) => [i, n]));
  const steps = (kept) => { let last = 0; return kept.map(([i, w]) => [place.get(i), w]).sort((a, b) => a[0] - b[0]).flatMap(([i, w]) => { const step = i - last; last = i; return [step, w]; }); };
  const model = {
    kind: READER_KIND, formatVersion: READER_FORMAT, set, threshold, params: s, vocab: vocab.map((i) => all[i]), idf: vocab.map((i) => idf[i]),
    known: enough(often(words.map((list) => list.map((w) => w.key).filter((k) => k !== '#')))),
    bias: Object.fromEntries(CLAIM_KINDS.map((k) => [k, raw[k].bias])), weights: Object.fromEntries(CLAIM_KINDS.map((k) => [k, steps(raw[k].kept)])),
    trainedOn: { ...trainedOn, texts: sorted.length, synthetic: true },
  };
  return { ...model, modelId: readerModelIdOf(model) };
}
export const fileOf = (model) => `// Generated by npm run claims:train-second-reader (Module 9). Do not edit: the modelId would no longer match.\n// Trained by the team on ${model.trainedOn.texts} made-up statements (synthetic).\nexport default ${JSON.stringify(model)};\n`;

// Every file that a text or a label comes from. Two of them have the same name, so the folder is part of it.
export const trainedOnFiles = () => Object.fromEntries([
  ...['situations', 'statements', 'split'].map((x) => [`benchmark/${basename(OLD_FILES[x])}`, OLD_FILES[x]]), ...['cases', 'statements', 'without'].map((x) => [`training/${NAMES[x]}`, join(TRAINING_DIR, NAMES[x])]),
].map(([name, file]) => [name, sha256(file).slice(0, 16)]));

// ---- cross-validation ----
// The cases and the texts without a claim are divided apart, so that each fold has its share of both.
export function foldsOf(items, { count, seed } = FOLDS) {
  const [cases, without] = [items.filter((it) => it.part !== 'without'), items.filter((it) => it.part === 'without')].map((list) => (list.length ? foldsBySituation(list, count, seed) : []));
  return Array.from({ length: count }, (_, f) => new Set([...(cases[f] ?? []), ...(without[f] ?? [])]));
}
// what a model that did not see the fold makes of its texts
export function readFold(items, fold, set, settings = {}) {
  const ready = readyModel(trainReader(items.filter((it) => !fold.has(it.situation)), { set, ...settings }));
  return items.filter((it) => fold.has(it.situation)).map((it) => [it.id, readWith(ready, it.text)]);
}
// sets -> Map(id -> reading) for each set; the folds run side by side in worker threads
export async function readAllFolds(sets) {
  const jobs = sets.flatMap((set) => Array.from({ length: FOLDS.count }, (_, f) => ({ set, f })));
  const found = new Map(sets.map((set) => [set, new Map()]));
  const one = () => new Promise((done, failed) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { second: true } });
    const next = () => { const job = jobs.shift(); if (job) worker.postMessage(job); else { worker.terminate(); done(); } };
    worker.on('message', ({ set, readings }) => { for (const [id, r] of readings) found.get(set).set(id, r); next(); });
    worker.on('error', failed);
    next();
  });
  await Promise.all(Array.from({ length: Math.min(4, cpus().length, jobs.length) }, one));
  return found;
}
if (!isMainThread && workerData?.second) {
  const items = loadAll();
  const folds = foldsOf(items);
  parentPort.on('message', ({ set, f }) => parentPort.postMessage({ set, readings: readFold(items, folds[f], set) }));
}

// ---- the questions ----
// What stays the same for every method: the claims of the card and the word lists, the kinds that are settled, the amounts that are taken.
export const prepare = (items) => items.map((it) => { const found = findClaims(it.text, { card: it.card }); return { it, found, settled: settledKinds({ card: it.card, found }), used: takenAmounts(it.text, found) }; });
export const rowsOf = (list, asked) => list.map(({ it, found }, i) => ({
  id: it.id, situation: it.situation, script: it.script, by: it.by, part: it.part, labels: it.claims, found: found.map(({ kind, amount, who }) => ({ kind, amount, who })), asked: asked[i].map(({ kind, amount, who }) => ({ kind, amount, who })),
}));
const withValue = (questions, reading) => questions.map((q) => ({ ...q, value: reading.scores[q.kind] }));
export const askWith = (list, readings, threshold) => list.map(({ it, settled, used }) => withValue(chooseQuestions(it.text, readings.get(it.id), { settled, used, threshold }), readings.get(it.id)));
export const curveOf = (list, readings, thresholds = THRESHOLDS) => thresholds.map((threshold) => {
  const asked = askWith(list, readings, threshold);
  return { threshold, questions: asked.reduce((n, a) => n + a.length, 0), right: asked.reduce((n, a, i) => n + a.filter((q) => list[i].it.kinds.includes(q.kind)).length, 0) };
});

// The model of the first evaluation in the same role: its own file, its own features, the same rules of a question.
export function oldReadings(items) {
  const model = checkClaimModel(JSON.parse(readFileSync(join(CLAIMS_DIR, 'models', MODEL_FILE), 'utf8')));
  const all = { ...model, threshold: 0 };
  const df = new Map();
  for (const it of loadAll().filter((x) => x.part === 'old_dev')) for (const k of new Set(readerWords(it.text).map((w) => w.key))) df.set(k, (df.get(k) ?? 0) + 1);
  return new Map(items.map((it) => [it.id, {
    known: new Set(readerWords(it.text).map((w) => w.key).filter((k) => k !== '#' && df.get(k) >= SETTINGS.minDf)).size,
    scores: modelScores(model, it.text), places: Object.fromEntries(findByModel(all, it.text).map((f) => [f.kind, f.places])),
  }]));
}

// The guess without words: what people with this card and this role say most often in the training data.
export function guessTable(items) {
  const people = [...new Map(items.filter((it) => it.part !== 'without').map((it) => [`${it.situation}-${it.by}`, it])).values()];
  return Map.groupBy(people, (it) => `${it.card}|${it.by}`);
}
export function guessFor({ it, settled, used }, table) {
  const like = table.get(`${it.card}|${it.by}`) ?? [];
  const amounts = readAmounts(it.text);
  const places = amounts.map((a, i) => a.first - amounts.slice(0, i).reduce((n, b) => n + b.last - b.first, 0));
  const free = amounts.find((_, i) => !used.includes(places[i]))?.value ?? null;
  const kinds = CLAIM_KINDS.filter((k) => !settled.has(k) && (k !== 'price' || free !== null)).map((kind) => ({ kind, value: like.filter((p) => p.kinds.includes(kind)).length / Math.max(1, like.length) }));
  const best = kinds.filter((k) => k.value > 0).sort((a, b) => b.value - a.value)[0];
  return best ? [{ kind: best.kind, amount: CLAIMS[best.kind].value === 'amount' ? free : null, who: null, value: best.value }] : [];
}
export function seededOrder(length, seed = FOLDS.seed) {
  const order = new Array(length);
  shuffle([...Array(length).keys()], seededRandom(seed)).forEach((i, n) => { order[i] = n; });
  return order;
}

// ---- the development numbers ----
export const COUNTED = Object.freeze(['old_test', 'new', 'without']); // the word lists were not tuned on these
const total = (asked) => asked.reduce((n, a) => n + a.length, 0);
const URDU = (r) => r.script === 'urdu';
export function development(items, readings, { threshold }) {
  const list = prepare(items.filter((it) => COUNTED.includes(it.part)));
  const order = seededOrder(list.length);
  const chosen = askWith(list, readings, threshold);
  const n = total(chosen);
  const folds = foldsOf(items);
  const tables = folds.map((fold) => guessTable(items.filter((it) => !fold.has(it.situation))));
  const guess = strongest(list.map((x) => guessFor(x, tables[folds.findIndex((f) => f.has(x.it.situation))])), n, order);
  const old = oldReadings(list.map((x) => x.it));
  const oldChoice = chooseThreshold(curveOf(list, old));
  const oldAsked = oldChoice && askWith(list, old, oldChoice.threshold);
  const same = strongest(askWith(list, old, THRESHOLDS[0]), n, order);
  const rows = rowsOf(list, chosen);
  const guessRows = rowsOf(list, guess);
  const some = (f) => measure(rows.filter(f));
  return {
    chosen: { ...measure(rows), intervals: intervals(rows, { guess: guessRows }) },
    parts: Object.fromEntries(COUNTED.map((p) => [p, some((r) => r.part === p)])), letters: { urdu: some(URDU), latin: some((r) => !URDU(r)) },
    firstModel: oldAsked ? { threshold: oldChoice.threshold, half: oldChoice.half, ...measure(rowsOf(list, oldAsked)) } : null,
    firstModelSameNumber: measure(rowsOf(list, same)), guess: measure(guessRows), guessWithout: guessRows.filter((r) => r.part === 'without' && r.asked.length).length,
    firstModelWithout: { byRule: oldAsked ? rowsOf(list, oldAsked).filter((r) => r.part === 'without').reduce((s, r) => s + r.asked.length, 0) : null, sameNumber: rowsOf(list, same).filter((r) => r.part === 'without').reduce((s, r) => s + r.asked.length, 0) },
  };
}

// ---- the program ----
const sha256 = (file) => createHash('sha256').update(readFileSync(file, 'utf8').replaceAll('\r\n', '\n')).digest('hex'); // the same on Windows
async function main() {
  const items = loadAll();
  const counts = Object.fromEntries(['old_dev', ...COUNTED].map((p) => [p, items.filter((it) => it.part === p).length]));
  console.log(`DEVELOPMENT NUMBERS (synthetic, not a result): ${items.length} texts: ${Object.entries(counts).map(([p, n]) => `${p} ${n}`).join(', ')}`);
  const trainedOn = { files: trainedOnFiles() };
  const readings = await readAllFolds(READER_SETS);
  const list = prepare(items.filter((it) => COUNTED.includes(it.part)));
  const candidates = READER_SETS.map((set) => {
    const curve = curveOf(list, readings.get(set));
    const choice = chooseThreshold(curve);
    const bytes = Buffer.byteLength(fileOf(trainReader(items, { set, threshold: choice?.threshold ?? 0.5, trainedOn })));
    console.log(`${set.padEnd(8)} ${choice ? `threshold ${choice.threshold}: ${choice.questions} questions, ${choice.right} right (${choice.share.toFixed(3)})${choice.half ? '' : ', LESS THAN HALF'}` : 'never 20 questions'}, file ${Math.round(bytes / 1024)} KB`);
    return { id: set, bytes, choice, curve: curve.map((c) => [c.threshold, c.questions, c.right]) };
  });
  const id = chooseCandidate(candidates);
  const { choice } = candidates.find((c) => c.id === id);
  const model = trainReader(items, { set: id, threshold: choice.threshold, trainedOn });
  readyModel(model);
  writeFileSync(MODEL_OUT, fileOf(model));
  const numbers = development(items, readings.get(id), { threshold: choice.threshold });
  mkdirSync(join(HERE, 'results'), { recursive: true });
  writeFileSync(DEVELOPMENT_FILE, `${JSON.stringify({ note: 'DEVELOPMENT NUMBERS on synthetic texts, 10-fold cross-validation by case. Not a result.', counts, folds: FOLDS, settings: SETTINGS, rules: SECOND_READER, id, model: { ...choice, modelId: model.modelId, bytes: Buffer.byteLength(fileOf(model)) }, candidates, ...numbers }, null, 1).replace(/\[\s+(-?[\d.]+),\s+(\d+),\s+(\d+)\s+\]/g, '[$1, $2, $3]')}\n`);
  console.log(`chosen: ${id}, threshold ${choice.threshold}, model ${model.modelId}, ${Math.round(Buffer.byteLength(fileOf(model)) / 1024)} KB`);
}
if (isMainThread && process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((err) => { console.error(err.message); process.exit(1); });
