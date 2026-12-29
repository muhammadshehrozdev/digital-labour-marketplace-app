// Module 9: the team's own small model for claims (services/dispute/claims/model.js, evaluation/claims/train.js), and the method "both".
import { describe, test, expect, vi } from 'vitest';
import { CLAIM_KINDS, LIVE_CLAIM_METHOD } from '../../config/claims.js';
import { claimFeatures, checkClaimModel, claimModelIdOf, modelScores } from '../../services/dispute/claims/model.js';
import { findClaims } from '../../services/dispute/claims/find.js';
import { chooseCandidate, chooseThreshold, foldsBySituation, trainModel } from '../../evaluation/claims/train.js';
import { CLAIM_SENTENCES } from '../helpers/claimSentences.js';

const SETTINGS = { set: 'all', steps: 60, minDf: 3, keep: 200, threshold: 0.5 };
const items = CLAIM_SENTENCES.map(([want, text], i) => ({ id: `T${String(i).padStart(3, '0')}`, situation: `S${i % 40}`, text, kinds: want === '-' ? [] : want.split(' ').map((c) => c.split(':')[0]) }));
const model = trainModel(items, SETTINGS);
const kinds = (text, options) => findClaims(text, options).map((c) => c.kind);

describe('features', () => {
  test('words, pairs, and groups of 2 to 5 letters with the edges of the word', () => {
    expect(claimFeatures('Paise nahi', { set: 'words' })).toEqual(['w:paise', 'w:nahi', 'p:paise nahi']);
    const letters = claimFeatures('aya', { set: 'letters' });
    expect(letters.sort()).toEqual(['l:<a', 'l:<ay', 'l:<aya', 'l:<aya>', 'l:a>', 'l:ay', 'l:aya', 'l:aya>', 'l:ya', 'l:ya>'].sort());
    expect(claimFeatures('aya', { set: 'all' }).length).toBe(1 + letters.length);
  });
  test('an amount is only "an amount", never the number itself', () => {
    const f = claimFeatures('mujhe 3500 nahi mile room 204 mein', { set: 'all' });
    expect(f).toContain('w:#');
    expect(f.join(' ')).not.toMatch(/\d/);
  });
  test.each(['', null, undefined, '...'])('%s: none', (text) => expect(claimFeatures(text, { set: 'all' })).toEqual([]));
});

describe('training', () => {
  test('the same statements in any order give the same file', () => {
    expect(JSON.stringify(trainModel([...items].reverse(), SETTINGS))).toBe(JSON.stringify(model));
  });
  test('only features of at least 3 statements, at most `keep` weights for a kind, rounded', () => {
    const seen = new Map();
    for (const it of items) for (const f of new Set(claimFeatures(it.text, { set: 'all' }))) seen.set(f, (seen.get(f) ?? 0) + 1);
    expect(model.vocab.every((f) => seen.get(f) >= 3)).toBe(true);
    for (const kind of CLAIM_KINDS) {
      expect(model.weights[kind].length).toBeLessThanOrEqual(200);
      for (const [i, w] of model.weights[kind]) { expect(i).toBeLessThan(model.vocab.length); expect(Math.round(w * 1000) / 1000).toBe(w); }
    }
    expect(JSON.stringify(model.vocab)).not.toMatch(/\d/);
  });
  test('it learns what it is shown', () => {
    const right = items.filter((it) => { const p = modelScores(model, it.text); return CLAIM_KINDS.every((k) => (p[k] >= 0.5) === it.kinds.includes(k)); }).length;
    expect(right / items.length).toBeGreaterThan(0.7);
  });
  test('folds: a situation is never in two folds, and every one is in one', () => {
    const folds = foldsBySituation(items, 5, 1);
    expect(folds.length).toBe(5);
    const all = folds.flatMap((f) => [...f]);
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe(40);
  });
  test('the best candidate; within 0.01 the smaller one; the first threshold with the highest value', () => {
    const of = (list) => list.map(([id, macroF1, size]) => ({ id, macroF1, size }));
    expect(chooseCandidate(of([['nb', 0.5, 1], ['words', 0.6, 2], ['letters', 0.7, 3], ['all', 0.705, 4]]))).toBe('letters');
    expect(chooseCandidate(of([['nb', 0.5, 1], ['words', 0.6, 2], ['letters', 0.7, 3], ['all', 0.72, 4]]))).toBe('all');
    expect(chooseThreshold([{ threshold: 0.4, macroF1: 0.7 }, { threshold: 0.45, macroF1: 0.71 }, { threshold: 0.5, macroF1: 0.71 }])).toBe(0.45);
  });
});

describe('the methods model and both', () => {
  test('a claim of the model has words of the text, an amount and its source', () => {
    const text = 'wo mere 3000 nahi de raha';
    const claim = findClaims(text, { method: 'model', model }).find((c) => c.kind === 'not_paid');
    expect(claim).toMatchObject({ kind: 'not_paid', amount: 3000, who: null, source: 'model' });
    expect(claim.words.length).toBeGreaterThan(0);
    for (const w of claim.words) expect(text).toContain(w);
  });
  test('both: everything of the rules, and what the model finds that the rules did not say or deny', () => {
    // a model that always finds "paid", "not_paid" and "damage", whatever the text says
    const always = { ...model, bias: Object.fromEntries(CLAIM_KINDS.map((k) => [k, ['paid', 'not_paid', 'damage'].includes(k) ? 20 : -20])) };
    delete always.modelId;
    always.modelId = claimModelIdOf(always);
    const rules = findClaims('mujhe 3500 nahi mile', { method: 'rules' });
    const both = findClaims('mujhe 3500 nahi mile', { method: 'both', model: always });
    expect(both.filter((c) => c.source === 'rules')).toEqual(rules);
    expect(both.map((c) => [c.kind, c.source])).toEqual([['not_paid', 'rules'], ['damage', 'model']]); // "paid" is the contrary of what the rules found
    expect(kinds('kuch bhi', { method: 'both', model: always }).sort()).toEqual(['damage', 'not_paid', 'paid']);
  });
  test('the card stays the first claim', () => {
    expect(findClaims('mujhe 3500 nahi mile', { method: 'both', model, card: 'not_paid' })[0]).toMatchObject({ kind: 'not_paid', amount: 3500, source: 'card' });
  });
  test('the website uses the rules; a model that cannot be used falls back to them with one line without personal data', () => {
    expect(LIVE_CLAIM_METHOD).toBe('rules');
    const text = 'mujhe 3500 nahi mile';
    for (const broken of [null, {}, { ...model, vocab: model.vocab.slice(1) }]) {
      const log = vi.fn();
      expect(findClaims(text, { method: 'both', model: broken, log })).toEqual(findClaims(text, { method: 'rules' }));
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0].join(' ')).not.toContain('3500');
    }
    expect(() => checkClaimModel({ ...model, threshold: 0.1 })).toThrow(/modelId/);
    expect(checkClaimModel(model)).toBe(model);
  });
});
