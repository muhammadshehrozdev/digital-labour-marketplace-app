// Module 9, second reader: the training, the folds and the guess without words, on a tiny invented set.
import { describe, expect, test } from 'vitest';
import { fileOf, foldsOf, guessFor, guessTable, prepare, readFold, seededOrder, trainReader } from '../../evaluation/claims/second-reader/train.js';
import { questionsFor, readWith, readyModel } from '../../services/dispute/claims/secondReader.js';

const FILL = ['eins zwei drei', 'zwei drei vier', 'vier eins drei'];
const items = Array.from({ length: 24 }, (_, i) => ({
  id: `T${String(i).padStart(3, '0')}-x`, situation: `T${Math.floor(i / 2)}`, by: i % 2 ? 'worker' : 'customer', script: 'english', part: 'new', card: i % 2 ? 'came' : null,
  text: `${FILL[i % 3]} ${i % 2 ? 'mirelo' : 'gorina'}`, kinds: [i % 2 ? 'not_paid' : 'damage'], claims: [{ kind: i % 2 ? 'not_paid' : 'damage', amount: null, who: null }],
}));

describe('the training', () => {
  test('the same data gives the same file, in any order of the statements', () => {
    const [a, b] = [trainReader(items), trainReader([...items].reverse())];
    expect(fileOf(a)).toBe(fileOf(b));
    expect(a.modelId).toMatch(/^[0-9a-f]{12}$/);
    expect(() => readyModel(a)).not.toThrow();
  });
  test('it learns the word that belongs to a kind; a rare word is no feature', () => {
    const model = trainReader([...items, { ...items[0], id: 'T999-x', text: 'eins seltenwort gorina' }], { threshold: 0.6 });
    expect(model.vocab).toContain('w:mirelo');
    expect(model.vocab.join()).not.toContain('seltenwort');
    expect(model.known).toEqual(expect.arrayContaining(['eins', 'mirelo']));
    expect(questionsFor('eins drei mirelo', { model }).map((q) => q.kind)).toEqual(['not_paid']);
    const { scores } = readWith(readyModel(model), 'eins drei mirelo');
    expect(scores.not_paid).toBeGreaterThan(scores.damage);
    expect(scores.cancelled).toBeLessThan(0.01); // never seen
  });
  test('only the strongest weights stay, in whole thousandths', () => {
    const model = trainReader(items, { keep: 2 });
    for (const list of Object.values(model.weights)) { expect(list.length).toBeLessThanOrEqual(4); expect(list.every(Number.isInteger)).toBe(true); }
  });
});

describe('the folds', () => {
  test('a case is never on both sides; the texts without a claim are divided too', () => {
    const without = Array.from({ length: 10 }, (_, i) => ({ ...items[0], id: `N${i}`, situation: `N${i}`, part: 'without', kinds: [], claims: [] }));
    const folds = foldsOf([...items, ...without], { count: 5, seed: 1 });
    expect(folds.flatMap((f) => [...f]).sort()).toEqual([...new Set([...items, ...without].map((it) => it.situation))].sort());
    for (const f of folds) expect([...f].filter((s) => s.startsWith('N'))).toHaveLength(2);
    const read = readFold(items, folds[0], 'pairs');
    expect(read.map(([id]) => id)).toEqual(items.filter((it) => folds[0].has(it.situation)).map((it) => it.id));
  });
});

describe('the guess without words', () => {
  const people = [['a', ['paid', 'finished']], ['b', ['finished']], ['c', ['price']]].map(([s, kinds]) => ({ situation: s, by: 'worker', card: null, kinds, part: 'new' }));
  const table = guessTable([...people, ...people]); // four statements of one person count once
  const guess = (text, card = null) => guessFor(prepare([{ text, card, by: 'worker' }])[0], table);
  test('the most frequent claim of people with this card and role, without a look at the words', () => {
    expect(table.get('null|worker')).toHaveLength(3);
    expect(guess('irgend etwas')).toEqual([{ kind: 'finished', amount: null, who: null, value: 2 / 3 }]);
  });
  test('nobody like this in the training data: no guess', () => expect(guess('irgend etwas', 'damage')).toEqual([]));
  test('a price only with a free amount', () => {
    const only = guessTable([people[2]]);
    expect(guessFor(prepare([{ text: 'irgend etwas', card: null, by: 'worker' }])[0], only)).toEqual([]);
    expect(guessFor(prepare([{ text: 'irgend etwas 2500', card: null, by: 'worker' }])[0], only)).toMatchObject([{ kind: 'price', amount: 2500 }]);
  });
  test('equal values are put in an order by the seed', () => { expect(seededOrder(5)).toEqual(seededOrder(5)); expect([...seededOrder(5)].sort()).toEqual([0, 1, 2, 3, 4]); });
});
