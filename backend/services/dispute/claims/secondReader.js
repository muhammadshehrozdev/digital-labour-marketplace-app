// The second reader (Module 9): which question the website asks after the word lists have read a statement. PURE.
// Trained by evaluation/claims/second-reader/train.js.
//   features  words in the form of wordKey() ("aaya" = "aya"), an amount is "#", other numbers are left out;
//             p: two neighbours, g: two words of one sentence with 1 to 3 words between them (l: groups of letters, only for the comparison)
//   value     (1 + log(times in the text)) * idf, then the whole vector is brought to length 1
//   score     1 / (1 + e^-(bias + sum of weight * value)), one for each kind of claim. It is never shown and never leaves this file's callers.
import { createHash } from 'node:crypto';
import { CLAIMS, CLAIM_KINDS } from '../../../config/claims.js';
import { SECOND_READER } from '../../../config/secondReader.js';
import { readAmounts } from './amounts.js';
import { vectorOf } from './model.js';
import { completeModelClaims, findByRules, wordKey } from './rules.js';
import { readWords } from './words.js';

export const READER_KIND = 'dlm-second-reader';
export const READER_FORMAT = 1;
export const READER_SETS = Object.freeze(['pairs', 'letters', 'both']);
export const SCALE = 1000; // the numbers of the file are whole thousandths: three decimals
const BETWEEN = 3; // at most so many words between the two words of a pair
const LETTERS = Object.freeze([2, 5]);
const STOP = /[.!?;\n۔؟]/;

// The words of a text: { text, key, start, stop }. stop: a new sentence begins here. The point of a number ("Rs. 500", ".5") is no end of a sentence.
export function readerWords(raw) {
  const words = readWords(raw);
  const amounts = words.length ? readAmounts(raw) : [];
  const out = [];
  let a = 0;
  let stop = false; // also for the word after a number that was left out
  for (let i = 0; i < words.length; i += 1) {
    const w = words[i];
    stop ||= STOP.test(w.before) && !(w.before === '.' && w.number !== null);
    if (amounts[a]?.first === i) { out.push({ text: '#', key: '#', start: w.start, stop }); stop = false; i = amounts[a].last; a += 1; } else if (w.number === null && !/\d/.test(w.text)) { out.push({ text: w.text, key: wordKey(w.text), start: w.start, stop }); stop = false; }
  }
  return out;
}
// -> [[feature, [numbers of its words]]]
export function readerFeatures(words, set) {
  const out = [];
  if (set !== 'letters') words.forEach((w, i) => {
    out.push([`w:${w.key}`, [i]]);
    for (let j = i + 1; j <= i + 1 + BETWEEN && words[j] && !words[j].stop; j += 1) out.push([`${j === i + 1 ? 'p' : 'g'}:${w.key} ${words[j].key}`, [i, j]]);
  });
  if (set !== 'pairs') words.forEach((w, i) => {
    if (w.text === '#') return;
    const letters = ['<', ...w.text, '>'];
    for (let n = LETTERS[0]; n <= LETTERS[1]; n += 1) for (let j = 0; j + n <= letters.length; j += 1) out.push([`l:${letters.slice(j, j + n).join('')}`, [i]]);
  });
  return out;
}

// ---- the model file ----
export const readerModelIdOf = ({ modelId: _id, ...rest }) => createHash('sha256').update(JSON.stringify(rest)).digest('hex').slice(0, 12); // eslint-disable-line no-unused-vars
const prepared = new WeakMap();
// weights: for each kind [step to the next feature number, weight, step, weight, …], so that the file stays small
export function readyModel(model) {
  if (model && prepared.has(model)) return prepared.get(model);
  const whole = (list) => Array.isArray(list) && list.every(Number.isInteger);
  const ok = model && model.kind === READER_KIND && model.formatVersion === READER_FORMAT && READER_SETS.includes(model.set) && model.threshold > 0 && model.threshold < 1
    && Array.isArray(model.vocab) && Array.isArray(model.known) && whole(model.idf) && model.idf.length === model.vocab.length
    && CLAIM_KINDS.every((k) => Number.isInteger(model.bias?.[k]) && whole(model.weights?.[k]) && model.weights[k].length % 2 === 0);
  if (!ok) throw new Error('second reader: not a valid model of this format');
  if (model.modelId !== readerModelIdOf(model)) throw new Error('second reader: the modelId does not match the model (the file was changed)');
  const weights = Object.fromEntries(CLAIM_KINDS.map((k) => {
    const map = new Map();
    for (let i = 0, at = 0; i < model.weights[k].length; i += 2) { at += model.weights[k][i]; map.set(at, model.weights[k][i + 1] / SCALE); }
    return [k, map];
  }));
  const ready = { set: model.set, threshold: model.threshold, index: new Map(model.vocab.map((f, i) => [f, i])), idf: model.idf.map((x) => x / SCALE), known: new Set(model.known), weights, bias: Object.fromEntries(CLAIM_KINDS.map((k) => [k, model.bias[k] / SCALE])) };
  prepared.set(model, ready);
  return ready;
}

// What the model makes of one text: how many different words it knows, and for each kind the score and the words that spoke for it the
// most (at most 3; none = nothing in the text speaks for this kind).
export function readWith(ready, text) {
  const words = readerWords(text);
  const features = readerFeatures(words, ready.set);
  const x = vectorOf(features.map(([f]) => f), ready.index, ready.idf);
  const [scores, places] = [{}, {}];
  for (const kind of CLAIM_KINDS) {
    const w = ready.weights[kind];
    let z = ready.bias[kind];
    for (const [i, v] of x) z += (w.get(i) ?? 0) * v;
    scores[kind] = 1 / (1 + Math.exp(-z));
    const push = words.map(() => 0);
    for (const [f, at] of features) { const i = ready.index.get(f); if (i !== undefined) for (const n of at) push[n] += ((w.get(i) ?? 0) * x.get(i)) / at.length; }
    places[kind] = [...push.keys()].filter((n) => push[n] > 0 && words[n].text !== '#').sort((a, b) => push[b] - push[a] || a - b).slice(0, 3).map((n) => words[n].start);
  }
  return { known: new Set(words.filter((w) => ready.known.has(w.key)).map((w) => w.key)).size, scores, places };
}

// The places of the amounts that belong to a claim of the word lists. A money card may have taken the only amount of the text
// (find.js): then that one is not free either.
export function takenAmounts(text, found) {
  const { used, amounts } = findByRules(text);
  if (used.length || amounts.length !== 1 || !found.some((c) => c.amount !== null)) return used;
  return [readAmounts(text)[0].first]; // the first amount: the words before it are counted one by one
}
// kinds that nobody has to be asked about: they are there already, or their contrary is, or they are never asked
export const settledKinds = ({ card = null, found = [] }, never = SECOND_READER.NEVER) => new Set([...never, ...[card, ...found.map((c) => c.kind)].filter(Boolean).flatMap((k) => [k, CLAIMS[k].opposite])]);

// reading: what readWith() gave; used: takenAmounts() -> the questions, the strongest first: [{ kind, amount, who, words }]
export function chooseQuestions(text, reading, { settled, used, threshold, max = SECOND_READER.MAX_QUESTIONS, minKnown = SECOND_READER.MIN_KNOWN_WORDS }) {
  if (reading.known < minKnown) return [];
  const { scores, places } = reading;
  const above = CLAIM_KINDS.filter((k) => !settled.has(k) && scores[k] >= threshold && places[k].length > 0).sort((a, b) => scores[b] - scores[a]);
  if (above.length === 0) return [];
  const kinds = above.filter((k, i) => { const other = above.indexOf(CLAIMS[k].opposite); return other < 0 || i < other; }); // of two contraries the stronger one
  const complete = (list) => completeModelClaims(text, list.map((kind) => ({ kind, places: places[kind] })), { used }).claims; // a price without an amount falls away here
  const first = complete(kinds);
  const asked = kinds.filter((k) => first.some((c) => c.kind === k)).slice(0, max);
  const claims = asked.length < kinds.length ? complete(asked) : first; // an amount may not stay with a question that is not asked
  return asked.flatMap((k) => claims.filter((c) => c.kind === k)).map(({ kind, amount, who, words }) => ({ kind, amount, who, words }));
}

// The questions for one statement. card, found: what the person picked and what findClaims() gave for the same words.
export function questionsFor(text, { card = null, found = [], model, settings = SECOND_READER, log = console.warn } = {}) {
  if (!settings.ON || typeof text !== 'string' || !text.trim()) return [];
  let ready;
  try { ready = readyModel(model); } catch { log('Claims: the second reader has no usable model; no question is asked.'); return []; }
  const settled = settledKinds({ card, found }, settings.NEVER);
  return chooseQuestions(text, readWith(ready, text), { settled, used: takenAmounts(text, found), threshold: ready.threshold, max: settings.MAX_QUESTIONS, minKnown: settings.MIN_KNOWN_WORDS });
}
