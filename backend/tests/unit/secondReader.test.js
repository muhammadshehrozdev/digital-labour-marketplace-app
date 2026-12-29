// Module 9: the second reader: its features, its score and the rules of a question.
// The models here are made by hand; the trained one is tested in secondReaderModel.test.js.
import { describe, expect, test, vi } from 'vitest';
import { CLAIMS, CLAIM_KINDS } from '../../config/claims.js';
import { SECOND_READER } from '../../config/secondReader.js';
import { alsoAsk } from '../../services/dispute/alsoAsk.js';
import { findClaims } from '../../services/dispute/claims/find.js';
import { claimFeatures } from '../../services/dispute/claims/model.js';
import { questionsFor, readWith, readerFeatures, readerWords, readyModel, takenAmounts } from '../../services/dispute/claims/secondReader.js';
import { handMade } from '../helpers/readerModel.js';

const features = (text, set = 'pairs') => readerFeatures(readerWords(text), set).map(([f]) => f);

describe('the features', () => {
  test('the usual spellings of a word are one word; an amount is #; other numbers are left out', () => {
    expect(readerWords('Aaya').map((w) => w.key)).toEqual(readerWords('aya').map((w) => w.key));
    expect(readerWords('kaam ke 3,000 rupay liye').map((w) => w.key)).toContain('#');
    expect(features('room 12 mein').some((f) => /\d/.test(f))).toBe(false);
    expect(features('teen hazar diye').filter((f) => f === 'w:#')).toHaveLength(1);
  });
  test('neighbours and wider pairs are different; at most three words stand between', () => {
    const f = features('eins zwei drei vier fuenf sechs');
    expect(f).toContain('p:eins zwei');
    expect(f).toContain('g:eins drei');
    expect(f).toContain('g:eins fuenf');
    expect(f).not.toContain('g:eins sechs');
    expect(f).not.toContain('g:eins zwei');
    expect(f).not.toContain('p:zwei eins'); // in their order
  });
  test('no pair over the end of a sentence; the point of a number is no end', () => {
    expect(features('eins. zwei')).not.toContain('p:eins zwei');
    expect(features('ایک۔ دو').some((f) => f.startsWith('p:'))).toBe(false);
    expect(features('eins, zwei')).toContain('p:eins zwei');
    expect(features('liye Rs. 500 wapas')).toEqual(expect.arrayContaining(['p:liye #', 'p:# wapas']));
    expect(features('eins 1.5 zwei')).toContain('p:eins zwei');
    expect(features('eins. 3 zwei')).not.toContain('p:eins zwei'); // the number is left out, the end of the sentence is not
  });
  test('the groups of letters are the ones of the first model', () => {
    for (const text of ['kaam nahi hua', 'I paid 3000 and he left', 'کام نہیں ہوا']) expect(features(text, 'letters').sort()).toEqual(claimFeatures(text, { set: 'letters' }).sort());
    expect(features('kaam hua', 'both')).toEqual([...features('kaam hua', 'pairs'), ...features('kaam hua', 'letters')]);
  });
  test('nothing to read gives nothing', () => { for (const x of ['', '   ', '12 34', null, undefined, 7]) expect(readerWords(x)).toEqual([]); });
});

// words that no list knows: "mirelo" stands for not_paid, "sabuto" for price, "gorina" for damage, "tilvano" for came
const strong = 9;
const model = handMade({
  not_paid: { 'w:mirelo': strong }, paid: { 'w:mirelo': strong - 2 }, price: { 'w:sabuto': strong }, damage: { 'w:gorina': strong + 2 }, behaviour: { 'w:tarkeno': strong * 2 },
  came: { 'w:tilvano': strong }, asked_more: { 'w:ruvado': strong - 1 }, finished: { 'w:eins': 0, 'w:zwei': 0, 'w:drei': 0, 'w:vier': 0 },
});
const ask = (text, more = {}) => questionsFor(text, { model, found: findClaims(text, { card: more.card ?? null }), log: () => {}, ...more });
const kinds = (list) => list.map((q) => q.kind);

describe('from the score to a question', () => {
  test('a claim that only the model finds becomes one question, with its words and without a score', () => {
    const [q, ...more] = ask('eins zwei mirelo');
    expect(more).toEqual([]);
    expect(q).toEqual({ kind: 'not_paid', amount: null, who: null, words: ['mirelo'] });
  });
  test('nothing with fewer than three known words, however high the score is', () => {
    expect(ask('mirelo')).toEqual([]);
    expect(ask('eins mirelo eins mirelo')).toEqual([]); // two different words
    expect(ask('eins mirelo 3000')).toEqual([]); // an amount is not a word
    expect(ask('eins mirelo xyzzy')).toEqual([]); // the third one is not known
  });
  test('never the kind of the card or of a found claim, and never its contrary', () => {
    expect(ask('eins zwei mirelo', { card: 'not_paid' })).toEqual([]);
    expect(ask('eins zwei mirelo', { card: 'paid' })).toEqual([]);
    const found = [{ kind: 'paid', amount: null, who: null, words: [], source: 'rules' }];
    expect(ask('eins zwei mirelo', { found })).toEqual([]);
    expect(kinds(ask('eins zwei mirelo', { card: 'damage' }))).toEqual(['not_paid']);
  });
  test('never a question about bad behaviour', () => {
    expect(SECOND_READER.NEVER).toEqual(['behaviour']);
    expect(ask('eins zwei tarkeno')).toEqual([]);
  });
  test('at most two, the strongest first', () => {
    expect(SECOND_READER.MAX_QUESTIONS).toBe(2);
    expect(kinds(ask('eins zwei mirelo gorina tilvano ruvado'))).toEqual(['damage', 'not_paid']);
  });
  test('of two contraries only the stronger one', () => {
    const both = handMade({ came: { 'w:mirelo': 9 }, not_came: { 'w:mirelo': 10 }, finished: { 'w:eins': 0, 'w:zwei': 0 } });
    expect(kinds(ask('eins zwei mirelo', { model: both }))).toEqual(['not_came']);
  });
  test('a kind that no word speaks for is not asked, even when the score is high', () => {
    const biased = handMade({ finished: { 'w:eins': -1, 'w:zwei': -1, 'w:drei': -1 } }, { bias: 5 });
    expect(ask('eins zwei drei', { model: biased })).toEqual([]);
  });
});

describe('the amount of a question', () => {
  test('the nearest free amount; a price without an amount is not asked', () => {
    expect(ask('eins zwei sabuto 2500')).toMatchObject([{ kind: 'price', amount: 2500 }]);
    expect(ask('eins zwei sabuto')).toEqual([]);
  });
  test('an amount that belongs to a claim of the word lists is not borrowed', () => {
    const text = '3000 mein baat tay hui thi, eins zwei mirelo';
    expect(findClaims(text)).toMatchObject([{ kind: 'price', amount: 3000 }]);
    expect(ask(text)).toMatchObject([{ kind: 'not_paid', amount: null }]);
  });
  test('two amounts, both of them taken: no amount', () => {
    const text = '3000 tay hua tha, us ne 5000 maange, eins zwei mirelo';
    expect(findClaims(text).map((c) => c.amount).sort()).toEqual([3000, 5000]);
    expect(ask(text)).toMatchObject([{ kind: 'not_paid', amount: null }]);
  });
  test('the only amount belongs to the money card when the lists found no words for it', () => {
    const text = 'eins zwei mirelo 2500';
    const found = findClaims(text, { card: 'extra_cost' });
    expect(found).toMatchObject([{ kind: 'extra_cost', amount: 2500 }]);
    expect(takenAmounts(text, found)).toEqual([3]);
    expect(ask(text, { card: 'extra_cost' })).toMatchObject([{ kind: 'not_paid', amount: null }]);
    expect(ask(text)).toMatchObject([{ kind: 'not_paid', amount: 2500 }]);
  });
  test('a question that is not asked takes no amount from the one that is', () => {
    const m = handMade({ damage: { 'w:gorina': 12 }, not_paid: { 'w:mirelo': 11 }, asked_more: { 'w:ruvado': 8 }, finished: { 'w:eins': 0, 'w:zwei': 0 } });
    expect(ask('eins zwei gorina, mirelo, ruvado 1800', { model: m })).toMatchObject([{ kind: 'damage' }, { kind: 'not_paid', amount: 1800 }]);
  });
  test('who cancelled is read like for the word lists', () => {
    const m = handMade({ cancelled: { 'w:mirelo': 9 }, finished: { 'w:eins': 0, 'w:zwei': 0 } });
    expect(ask('eins zwei main ne mirelo', { model: m })).toMatchObject([{ kind: 'cancelled', who: 'me', amount: null }]);
  });
});

describe('when something is wrong, nobody is asked', () => {
  const text = 'geheim eins zwei mirelo';
  test('switched off, or no words', () => {
    expect(ask(text, { settings: { ...SECOND_READER, ON: false } })).toEqual([]);
    for (const nothing of ['', '   ', null, undefined]) expect(questionsFor(nothing, { model })).toEqual([]);
  });
  test.each([
    ['missing', null], ['undefined', undefined], ['another file', { kind: 'dlm-job-nb' }], ['changed after the training', { ...model, threshold: 0.1 }],
    ['cut off', { ...model, idf: [] }], ['a weight that is no number', { ...model, weights: { ...model.weights, paid: ['x', 1] } }],
  ])('a model that is %s: one line in the log, without a word of the person', (_, broken) => {
    const log = vi.fn();
    expect(questionsFor(text, { model: broken ?? null, found: [], log })).toEqual([]);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0].join(' ')).not.toMatch(/geheim|mirelo/);
  });
});

test('whatever breaks inside, alsoAsk() asks nothing and its line in the log holds no word of the person', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(alsoAsk('zumbo karmo the switch', { card: 'no_such_card', found: [] })).toEqual([]); // a card that does not exist makes the reader throw
  expect(log).toHaveBeenCalledTimes(1);
  expect(log.mock.calls[0].join(' ')).toMatch(/^the second reader failed \(TypeError\); no question is asked$/);
  log.mockRestore();
});

describe('for any text', () => {
  test('500 characters without a full stop, and odd input: at most two questions with right fields, always the same', () => {
    const texts = ['eins zwei mirelo gorina '.repeat(20).slice(0, 500), 'mirelo'.repeat(80), '؟؟؟ 3000 3000 3000 eins zwei drei sabuto', 'Rs. Rs. eins zwei gorina -5 1/2'];
    for (const text of texts) {
      const list = ask(text);
      expect(list.length).toBeLessThanOrEqual(2);
      expect(ask(text)).toEqual(list);
      for (const q of list) {
        expect(Object.keys(q)).toEqual(['kind', 'amount', 'who', 'words']);
        expect(CLAIM_KINDS).toContain(q.kind);
        if (CLAIMS[q.kind].value !== 'amount') expect(q.amount).toBe(null);
        for (const w of q.words) expect(text).toContain(w);
      }
    }
  });
  test('the scores are numbers between 0 and 1', () => {
    const { scores, known } = readWith(readyModel(model), 'eins zwei mirelo');
    expect(known).toBe(3);
    for (const k of CLAIM_KINDS) { expect(scores[k]).toBeGreaterThan(0); expect(scores[k]).toBeLessThan(1); }
  });
});
