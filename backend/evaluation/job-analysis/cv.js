// Module 6: the stratified split and the cross-validation. PURE.
//
// Split: stratified by gold_category ("none" is its own stratum), seed 20261124, 40% development / 60% test. Strata
// in taxonomy order, then "none"; ONE generator (seeded mulberry32 of Module 2) for all strata in that order; each
// stratum (in file order) is shuffled with Fisher-Yates, then the first Math.round(0.4 * n) items go to development.
//
// Cross-validation, on the development file only: stratified 5 folds (seed 20261124). Classes in label order, one
// generator; each class is shuffled, then its items are dealt round-robin to the folds with ONE counter that goes on
// across classes (so the folds have about the same size; a class with fewer than 5 items is in fewer folds). The
// vocabulary and minDf are computed INSIDE each training fold (no leakage). Score of a setting = the mean of the five
// per-fold macro-F1 values. Choice: the highest mean rounded to 3 decimals; ties -> the larger alpha, then ngram 1,
// then minDf 3 (the simpler model).
//
// Grouped by situation. When the items carry a situation (a
// benchmark), the unit of the split and of the folds is the SITUATION, so its four items always stay together: the
// rows are taken in id order, the situations in order of first appearance (so the row order of the file does not
// matter; in a checked benchmark the ids and situations already are in that order). Split: strata = the situation's
// category, the first Math.round(0.4 * n) SITUATIONS of each shuffled stratum go to development. Folds: the
// situations of each class are shuffled and dealt round-robin with the one counter. Without situations: unchanged.
import { CATEGORY_IDS } from '../../config/skillTaxonomy.js';
import { train, predict, LABEL_ORDER } from '../../services/jobAnalyzer/naiveBayes.js';
import { macroF1, seededRandom, SEED } from './metrics.js';
import { NONE } from './dataset.js';
import { byId, isGrouped, shuffle, situationGroups } from './groups.js';

export { isGrouped, shuffle, situationGroups };

export const DEV_SHARE = 0.4;
export const FOLDS = 5;
export const GRID = Object.freeze({ alpha: [0.1, 0.5, 1.0], ngram: [1, 2], minDf: [2, 3] });


// The grouped split. dev / test: item ids in id order; devSituations / testSituations in order of first
// appearance; strata: items and situations on each side.
function groupedSplit(items, { seed, devShare }) {
  const rand = seededRandom(seed);
  const groups = situationGroups(items, (it) => it.gold.category, 'gold_category');
  const inDev = new Set();
  const strata = {};
  const itemsOf = (gs) => gs.reduce((sum, g) => sum + g.ids.length, 0);
  for (const name of [...CATEGORY_IDS, NONE]) {
    const members = groups.filter((g) => g.label === name);
    if (members.length === 0) continue;
    const shuffled = shuffle(members, rand);
    const take = Math.round(devShare * members.length);
    shuffled.slice(0, take).forEach((g) => inDev.add(g.situation));
    strata[name] = {
      items: itemsOf(members),
      dev: itemsOf(shuffled.slice(0, take)),
      test: itemsOf(shuffled.slice(take)),
      situations: members.length,
      devSituations: take,
      testSituations: members.length - take,
    };
  }
  const sorted = [...items].sort(byId);
  const known = new Set(Object.keys(strata));
  const side = (dev) => sorted.filter((it) => known.has(it.gold.category) && inDev.has(it.situation) === dev).map((it) => it.id);
  const situations = (dev) => groups.filter((g) => known.has(g.label) && inDev.has(g.situation) === dev).map((g) => g.situation);
  return { seed, devShare, groupedBy: 'situation', dev: side(true), test: side(false), devSituations: situations(true), testSituations: situations(false), strata };
}

// items: [{ id, gold: { category } }] -> { dev: [ids], test: [ids], strata: { name: { items, dev, test } } }
// With situations: the grouped split above (also groupedBy, devSituations, testSituations, situation counts).
export function stratifiedSplit(items, { seed = SEED, devShare = DEV_SHARE } = {}) {
  if (isGrouped(items)) return groupedSplit(items, { seed, devShare });
  const rand = seededRandom(seed);
  const dev = [];
  const test = [];
  const strata = {};
  for (const name of [...CATEGORY_IDS, NONE]) {
    const members = items.filter((it) => it.gold.category === name);
    if (members.length === 0) continue;
    const shuffled = shuffle(members, rand);
    const take = Math.round(devShare * members.length);
    shuffled.slice(0, take).forEach((it) => dev.push(it.id));
    shuffled.slice(take).forEach((it) => test.push(it.id));
    strata[name] = { items: members.length, dev: take, test: members.length - take };
  }
  return { seed, devShare, dev, test, strata };
}

// The training examples of one label: every category item, "none" included (the category model has the class "none");
// task-type items with a task type. An item's situation (benchmark) goes with its
// example, for the grouped folds.
export function examplesFor(items, label) {
  const example = (it, value) => ({ id: it.id, text: it.text, label: value, ...(it.situation ? { situation: it.situation } : {}) });
  if (label === 'category') return items.map((it) => example(it, it.gold.category));
  if (label === 'task_type') return items.filter((it) => it.gold.taskType).map((it) => example(it, it.gold.taskType));
  throw new Error('label must be category or task_type');
}

// examples: [{ id, text, label, situation? }] -> Map id -> fold number (0..folds-1)
export function assignFolds(examples, { label, seed = SEED, folds = FOLDS } = {}) {
  const rand = seededRandom(seed);
  const order = LABEL_ORDER[label] ?? [...new Set(examples.map((e) => e.label))].sort();
  const foldOf = new Map();
  let counter = 0;
  if (isGrouped(examples)) {
    // whole situations are dealt, so a situation never sits in two folds
    const groups = situationGroups(examples, (e) => e.label, 'labels');
    for (const c of order) {
      for (const g of shuffle(groups.filter((x) => x.label === c), rand)) {
        for (const id of g.ids) foldOf.set(id, counter % folds);
        counter += 1;
      }
    }
    return foldOf;
  }
  for (const c of order) {
    for (const e of shuffle(examples.filter((x) => x.label === c), rand)) {
      foldOf.set(e.id, counter % folds);
      counter += 1;
    }
  }
  return foldOf;
}

// The model of one training fold: trained ONLY on the other folds' items (its vocabulary and minDf too).
export const trainFold = (examples, foldOf, k, params, label) => train(examples.filter((e) => foldOf.get(e.id) !== k), { label, ...params });

const ALPHA_ORDER = (a, b) => b.alpha - a.alpha || a.ngram - b.ngram || b.minDf - a.minDf;

// When the examples hold the class "none", the classifier's "no trade" answer (suggested: null) IS that class, so a
// correct "no trade" counts as right. Otherwise null stays "no answer".
export const cvAnswer = (examples, label) => {
  const hasNone = label === 'category' && examples.some((e) => e.label === NONE);
  return (suggested) => (suggested === null && hasNone ? NONE : suggested);
};

export function crossValidate(examples, { label, seed = SEED, folds = FOLDS, grid = GRID } = {}) {
  const foldOf = assignFolds(examples, { label, seed, folds });
  const answer = cvAnswer(examples, label);
  const settings = grid.alpha.flatMap((alpha) => grid.ngram.flatMap((ngram) => grid.minDf.map((minDf) => ({ alpha, ngram, minDf }))));
  const rows = settings.map((params) => {
    const perFold = [];
    for (let k = 0; k < folds; k += 1) {
      const held = examples.filter((e) => foldOf.get(e.id) === k);
      if (held.length === 0) continue;
      const model = trainFold(examples, foldOf, k, params, label);
      perFold.push(macroF1(held.map((e) => e.label), held.map((e) => answer(predict(model, e.text).suggested))));
    }
    const meanF1 = perFold.reduce((a, b) => a + b, 0) / (perFold.length || 1);
    return { ...params, foldMacroF1: perFold, meanMacroF1: meanF1, rounded: Math.round(meanF1 * 1000) / 1000 };
  });
  const chosen = [...rows].sort((a, b) => b.rounded - a.rounded || ALPHA_ORDER(a, b))[0];
  const perClass = {};
  for (const e of examples) {
    perClass[e.label] ??= new Set();
    perClass[e.label].add(foldOf.get(e.id));
  }
  return {
    label,
    seed,
    folds,
    items: examples.length,
    rows,
    chosen: { alpha: chosen.alpha, ngram: chosen.ngram, minDf: chosen.minDf },
    classesInFewerFolds: Object.entries(perClass).filter(([, s]) => s.size < folds).map(([c, s]) => ({ label: c, folds: s.size })),
  };
}
