// The team's own small model for claims (Module 9): one logistic regression per kind of claim, "yes" or "no", so a statement can have
// several claims. PURE, plain JavaScript. Trained by evaluation/claims/train.js on the development statements only; the website does not
// load it in this version (LIVE_CLAIM_METHOD is 'rules').
//   features  words, pairs of words, and groups of 2 to 5 letters inside a word with its edges ("<ay", "ya>"): Roman Urdu has many
//             spellings of one word, and most of their letter groups are the same
//   value     (1 + log(times in the text)) * idf, then the whole vector is brought to length 1
//   score     1 / (1 + e^-(bias + sum of weight * value)); a claim when the score is at least the threshold
import { createHash } from 'node:crypto';
import { CLAIM_KINDS } from '../../../config/claims.js';
import { readAmounts } from './amounts.js';
import { readWords } from './words.js';

export const CLAIM_MODEL_KIND = 'dlm-claims-lr';
export const CLAIM_MODEL_FORMAT = 1;
export const FEATURE_SETS = Object.freeze(['words', 'letters', 'all']);
const LETTERS = Object.freeze([2, 5]);

// The words of a text: an amount is '#', another number '0' is left out (a number could tell who somebody is).
function modelWords(text) {
  if (typeof text !== 'string') return [];
  const amounts = readAmounts(text);
  const words = readWords(text);
  const out = [];
  let a = 0;
  for (let i = 0; i < words.length; i += 1) {
    if (amounts[a]?.first === i) { out.push({ text: '#', start: amounts[a].start, end: amounts[a].end }); i = amounts[a].last; a += 1; } else if (words[i].number === null && !/\d/.test(words[i].text)) out.push(words[i]);
  }
  return out;
}
function featuresOfWords(words, set) {
  const out = []; // [feature, number of the word]
  if (set !== 'letters') {
    words.forEach((w, i) => out.push([`w:${w.text}`, i]));
    for (let i = 0; i + 1 < words.length; i += 1) out.push([`p:${words[i].text} ${words[i + 1].text}`, i]);
  }
  if (set !== 'words') {
    words.forEach((w, i) => {
      if (w.text === '#') return;
      const letters = ['<', ...w.text, '>'];
      for (let n = LETTERS[0]; n <= LETTERS[1]; n += 1) for (let j = 0; j + n <= letters.length; j += 1) out.push([`l:${letters.slice(j, j + n).join('')}`, i]);
    });
  }
  return out;
}
export const claimFeatures = (text, { set }) => featuresOfWords(modelWords(text), set).map(([f]) => f);

// features -> Map(number of the feature -> value), length 1
export function vectorOf(features, index, idf) {
  const counts = new Map();
  for (const f of features) { const i = index.get(f); if (i !== undefined) counts.set(i, (counts.get(i) ?? 0) + 1); }
  let sum = 0;
  for (const [i, n] of counts) { const v = (1 + Math.log(n)) * idf[i]; counts.set(i, v); sum += v * v; }
  const length = Math.sqrt(sum) || 1;
  for (const [i, v] of counts) counts.set(i, v / length);
  return counts;
}

export const claimModelIdOf = ({ modelId, ...rest }) => createHash('sha256').update(JSON.stringify(rest)).digest('hex').slice(0, 12); // eslint-disable-line no-unused-vars
const checked = new WeakSet();
export function checkClaimModel(model) {
  if (model && checked.has(model)) return model;
  const ok = model && model.kind === CLAIM_MODEL_KIND && model.formatVersion === CLAIM_MODEL_FORMAT && FEATURE_SETS.includes(model.set) && Array.isArray(model.vocab)
    && Array.isArray(model.idf) && model.idf.length === model.vocab.length && model.threshold > 0 && model.threshold < 1
    && CLAIM_KINDS.every((k) => Number.isFinite(model.bias?.[k]) && Array.isArray(model.weights?.[k]) && model.weights[k].every(([i, w]) => i >= 0 && i < model.vocab.length && Number.isFinite(w)));
  if (!ok) throw new Error('claims model: not a valid model of this format');
  if (model.modelId !== claimModelIdOf(model)) throw new Error('claims model: the modelId does not match the model (the file was changed)');
  checked.add(model);
  return model;
}

const prepared = new WeakMap();
function ready(model) {
  if (!prepared.has(model)) prepared.set(model, { index: new Map(model.vocab.map((f, i) => [f, i])), weights: Object.fromEntries(CLAIM_KINDS.map((k) => [k, new Map(model.weights[k])])) });
  return prepared.get(model);
}
// kind -> a number from 0 to 1. For the evaluation and the threshold only: never shown to anybody.
export function modelScores(model, text) {
  const { index, weights } = ready(model);
  const x = vectorOf(claimFeatures(text, { set: model.set }), index, model.idf);
  return Object.fromEntries(CLAIM_KINDS.map((k) => {
    let z = model.bias[k];
    for (const [i, v] of x) z += (weights[k].get(i) ?? 0) * v;
    return [k, 1 / (1 + Math.exp(-z))];
  }));
}

// The kinds above the threshold, each with the places of the words that spoke for it the most (at most 3).
export function findByModel(model, text) {
  const { index, weights } = ready(model);
  const words = modelWords(text);
  const features = featuresOfWords(words, model.set);
  const x = vectorOf(features.map(([f]) => f), index, model.idf);
  const scores = modelScores(model, text);
  return CLAIM_KINDS.filter((k) => scores[k] >= model.threshold).map((kind) => {
    const push = words.map(() => 0);
    for (const [f, w] of features) { const i = index.get(f); if (i !== undefined) push[w] += (weights[kind].get(i) ?? 0) * x.get(i); }
    const best = [...push.keys()].filter((i) => push[i] > 0 && words[i].text !== '#').sort((a, b) => push[b] - push[a] || a - b).slice(0, 3);
    return { kind, score: scores[kind], places: best.map((i) => words[i].start) };
  });
}
