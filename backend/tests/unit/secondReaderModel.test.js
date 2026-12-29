// Module 9: the trained model of the second reader that is live, and what a person meets with it. Words of our own, no sentence of the data.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { CLAIMS, CLAIM_KINDS } from '../../config/claims.js';
import { SECOND_READER, SECOND_READER_MODEL as MODEL } from '../../config/secondReader.js';
import { DEVELOPMENT_FILE, trainedOnFiles } from '../../evaluation/claims/second-reader/train.js';
import { findClaims } from '../../services/dispute/claims/find.js';
import { questionsFor, readyModel } from '../../services/dispute/claims/secondReader.js';

const read = (f) => readFileSync(f, 'utf8').replaceAll('\r\n', '\n');
const development = JSON.parse(read(DEVELOPMENT_FILE));
const ask = (text, card = null) => questionsFor(text, { card, found: findClaims(text, { card }), model: MODEL });

describe('the file of the model', () => {
  test('valid, small enough, and the one that the development numbers are about', () => {
    expect(readyModel(MODEL)).toMatchObject({ set: development.id, threshold: development.model.threshold });
    expect(MODEL.modelId).toBe(development.model.modelId);
    expect(statSync(join(import.meta.dirname, '../../config/claimModel.generated.js')).size).toBeLessThanOrEqual(500 * 1024);
  });
  test('trained on the committed data', () => {
    expect(MODEL.trainedOn).toEqual({ files: trainedOnFiles(), texts: 2120, synthetic: true });
    expect(Object.keys(trainedOnFiles())).toEqual(['benchmark/situations-v1.json', 'benchmark/statements-v1.csv', 'benchmark/split-v1.json', 'training/cases-v1.json', 'training/statements-v1.csv', 'training/without-claims-v1.csv']);
  });
  test('chosen by the rule: at least one half of its questions right in the development numbers', () => {
    const picked = development.candidates.find((c) => c.id === development.id);
    expect(picked.choice.half).toBe(true);
    for (const c of development.candidates) if (c.choice?.half) expect(picked.choice.right).toBeGreaterThanOrEqual(c.choice.right - 2);
  });
});

describe('what a person meets', () => {
  test.each(['hello bhai kaise ho', 'hi', 'please help me', 'shukriya', 'السلام علیکم', '', '   ', '...', '12345'])('"%s": no question', (text) => {
    for (const card of [null, 'bad_quality', 'paid']) expect(ask(text, card)).toEqual([]);
  });
  test('500 characters without any full stop, as from voice typing: at most two questions, quickly', () => {
    const text = 'main ne us ko bola tha ke kaam theek se karo magar us ne nahi suna aur phir woh chala gaya '.repeat(6).slice(0, 500);
    const started = performance.now();
    expect(ask(text).length).toBeLessThanOrEqual(2);
    expect(performance.now() - started).toBeLessThan(500);
  });
  test('two amounts that belong to what the word lists found: no question borrows one of them', () => {
    const text = 'we agreed on 5000 rupees and i paid 2000 rupees in cash';
    const used = findClaims(text, {}).map((c) => c.amount).filter(Boolean);
    expect(used.sort()).toEqual([2000, 5000]);
    for (const q of ask(text)) expect(q.amount).toBe(null);
  });
  // a program that makes texts out of the words that the model knows: the rules of a question hold for every one of them
  test('any mixture of known words: at most two questions, never bad behaviour, never what is there already or its contrary, no price without an amount', () => {
    const words = MODEL.known;
    let asked = 0;
    for (let n = 0; n < 600; n += 1) {
      const text = Array.from({ length: 4 + (n % 22) }, (_, i) => ((n + i) % 9 === 4 ? String(500 + ((n * 37 + i) % 90) * 50) : words[(n * 131 + i * (17 + (n % 13))) % words.length])).join(' ');
      const card = n % 3 ? CLAIM_KINDS[n % 14] : null;
      const found = findClaims(text, { card });
      const questions = questionsFor(text, { card, found, model: MODEL });
      const there = new Set([card, ...found.map((c) => c.kind)].filter(Boolean).flatMap((k) => [k, CLAIMS[k].opposite]));
      expect(questions.length).toBeLessThanOrEqual(SECOND_READER.MAX_QUESTIONS);
      for (const q of questions) {
        expect(q.kind).not.toBe('behaviour');
        expect(there.has(q.kind)).toBe(false);
        if (q.kind === 'price') expect(q.amount).toBeGreaterThan(0);
        if (CLAIMS[q.kind].value !== 'amount') expect(q.amount).toBe(null);
      }
      if (questions.length === 2) expect(CLAIMS[questions[0].kind].opposite).not.toBe(questions[1].kind);
      const amounts = questions.map((q) => q.amount).filter(Boolean);
      expect(new Set(amounts).size).toBe(amounts.length);
      asked += questions.length;
    }
    expect(asked).toBeGreaterThan(50); // otherwise this test says nothing
  });
});
