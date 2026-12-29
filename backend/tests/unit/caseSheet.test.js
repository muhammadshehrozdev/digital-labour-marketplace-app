// Module 9: what the admin page shows of a case (services/dispute/sheet.js, pure): the claim table, what both say, where they differ, what
// is missing, and ready questions that fit. Codes only; never a decision, a score or a word about who is right.
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { caseSheet } from '../../services/dispute/sheet.js';

const c = (kind, amount = null, who = null, source = 'rules') => ({ kind, amount, who, words: [], source });
const said = (claims, extra = {}) => ({ at: new Date(), card: claims[0]?.kind ?? null, stance: null, text: 'some words', claims, found: claims, corrected: null, confirmed: true, recording: null, ...extra });
const facts = (extra = {}) => ({
  record: 'sealed', agreed: { version: 1, by: 'customer', amount: 3000, unit: 'job', quantity: 1, total: 3000, advance: null }, older: [], offers: [], payments: [],
  done: { customer: true, worker: true }, completion: 'both', noShow: { reported: false, answer: null }, contestedBy: null, cancelledBy: null, photos: 0, ...extra,
});
const kase = (statement, answer = null, extra = {}) => ({ kind: 'payment', openedBy: 'customer', statement: said(statement), answer: answer && said(answer), questions: [], ...extra });
const sheet = (k, f = facts()) => caseSheet(k, f);

describe('the claim table', () => {
  test('every claim of both people with the result of the comparison', () => {
    const s = sheet(kase([c('paid', 3000), c('price', 3000)], [c('not_paid', null, null, 'card')]), facts({ payments: [{ id: 'p', kind: 'final', amount: 3000, by: 'customer', state: 'disputed', decided: null }] }));
    expect(s.claims).toEqual([
      { by: 'customer', kind: 'paid', amount: 3000, who: null, words: [], source: 'rules', confirmed: true, result: 'no_record', why: 'not_confirmed_or_other_amount', refs: ['payments'] },
      { by: 'customer', kind: 'price', amount: 3000, who: null, words: [], source: 'rules', confirmed: true, result: 'same', why: 'agreed_amount', refs: ['agreement'] },
      { by: 'worker', kind: 'not_paid', amount: null, who: null, words: [], source: 'card', confirmed: true, result: 'no_record', why: 'part_or_not_confirmed', refs: ['payments'] },
    ]);
  });
  test('the admin\'s correction counts, and what the person took out is named apart', () => {
    const k = kase([c('paid', 3000)]);
    k.statement.found = [c('paid', 3000), c('finished')];
    k.statement.corrected = [c('paid', 2000, null, 'admin')];
    const s = sheet(k);
    expect(s.claims.map((x) => [x.kind, x.amount])).toEqual([['paid', 2000]]);
    expect(s.takenOut).toEqual([{ by: 'customer', kind: 'finished', amount: null, who: null }]);
  });
  test('a record that is not in order: nothing is compared', () => {
    const s = sheet(kase([c('price', 3000)]), facts({ record: 'changed' }));
    expect(s.claims[0]).toMatchObject({ result: 'not_checked', why: 'record_changed' });
    expect(s.missing).toContain('record_not_usable');
  });
});

test('the numbers that the reasons of the table name: the agreed price, confirmed payments, what each person wrote down himself', () => {
  const pay = (by, state, amount, extra = {}) => ({ id: `${by}${amount}`, kind: 'final', amount, by, state, decided: null, ...extra });
  const f = facts({ payments: [pay('customer', 'confirmed', 1000), pay('customer', 'waiting', 500), pay('worker', 'disputed', 300), pay('customer', 'not_counted', 900, { decided: 'not_received' }), pay('customer', 'confirmed', 200, { kind: 'materials' })], cancelledBy: 'worker' });
  expect(sheet(kase([c('paid')]), f).known).toEqual({ agreed: f.agreed, confirmed: 1200, extra: 200, own: { customer: 1500, worker: 1300 }, cancelledBy: 'worker' });
  expect(sheet(kase([c('paid')]), facts({ agreed: null })).known).toEqual({ agreed: null, confirmed: 0, extra: 0, own: { customer: 0, worker: 0 }, cancelledBy: null });
});

describe('both say, they differ, only one says', () => {
  const summary = (a, b) => sheet(kase(a, b)).summary.map((x) => [x.type, x.claims.map((y) => `${y.by}:${y.kind}${y.amount ? ` ${y.amount}` : ''}`).join(' | ')]);
  test.each([
    ['the same claim', [c('finished')], [c('finished')], [['both', 'customer:finished | worker:finished']]],
    ['the same claim, one without an amount', [c('price', 3000)], [c('price')], [['both', 'customer:price 3000 | worker:price']]],
    ['two prices', [c('price', 3000)], [c('price', 5000)], [['differ', 'customer:price 3000 | worker:price 5000']]],
    ['opposites', [c('paid', 3000)], [c('not_paid')], [['differ', 'customer:paid 3000 | worker:not_paid']]],
    ['only one', [c('damage')], [c('finished')], [['one', 'customer:damage'], ['one', 'worker:finished']]],
    ['half paid, half not: both pairs are named', [c('paid', 1500), c('not_paid', 1500)], [c('not_paid', 1500)], [['differ', 'customer:paid 1500 | worker:not_paid 1500'], ['both', 'customer:not_paid 1500 | worker:not_paid 1500']]],
  ])('%s', (_name, a, b, expected) => { expect(summary(a, b)).toEqual(expected); });
  test('who cancelled: "me" and "other" are the same person when two people say it', () => {
    const who = (a, b) => sheet(kase([c('cancelled', null, a)], [c('cancelled', null, b)])).summary[0].type;
    expect([who('other', 'me'), who('me', 'me'), who('other', 'other'), who(null, 'me')]).toEqual(['both', 'differ', 'differ', 'both']);
  });
  test('without an answer nothing is compared between the two', () => {
    const s = sheet(kase([c('paid', 3000)]));
    expect(s.summary).toEqual([{ type: 'one', claims: [{ by: 'customer', kind: 'paid', amount: 3000, who: null }] }]);
    expect(s.missing).toContain('no_answer');
  });
});

describe('what is missing, and the ready questions', () => {
  const missing = (k, f) => sheet(k, f).missing;
  const asked = (k, f) => sheet(k, f).suggested.map((q) => `${q.to}:${q.code}`);
  test('nothing agreed, an amount that is not said, no payment record, only one person wrote it down', () => {
    const k = kase([c('paid')], [c('not_paid')]);
    expect(missing(k, facts({ agreed: null }))).toEqual(['nothing_agreed', 'no_amount:customer', 'no_amount:worker', 'no_payment_record']);
    const own = { id: 'p', kind: 'final', amount: 3000, by: 'customer', state: 'waiting', decided: null };
    expect(missing(k, facts({ payments: [own] }))).toEqual(['no_amount:customer', 'no_amount:worker', 'only_own_payment_record']);
    expect(missing(k, facts({ payments: [{ ...own, state: 'confirmed' }] }))).toEqual(['no_amount:customer', 'no_amount:worker']);
  });
  test('photos are named only where they matter', () => {
    expect(missing(kase([c('bad_quality')], [c('finished')], { kind: 'quality' }))).toEqual(['no_photos']);
    expect(missing(kase([c('bad_quality')], [c('finished')], { kind: 'quality' }), facts({ photos: 2 }))).toEqual([]);
    expect(missing(kase([c('price', 3000)], [c('price', 3000)]))).toEqual([]);
  });
  test('questions that fit, to the right person, and never one that was asked already', () => {
    const k = kase([c('paid')], [c('not_paid', 500)]);
    expect(asked(k)).toEqual(['customer:how_much', 'customer:how_paid', 'customer:when']);
    k.questions = [{ to: 'customer', code: 'how_paid' }, { to: 'worker', code: 'how_much' }];
    expect(asked(k)).toEqual(['customer:how_much', 'customer:when']);
    const quiet = kase([c('bad_quality')], null, { kind: 'quality' });
    expect(asked(quiet)).toEqual([]); // there are words
    quiet.statement.text = '';
    expect(asked(quiet)).toEqual(['customer:what_is_wrong']);
    expect(asked(kase([], null, { kind: 'damage', statement: said([], { text: '' }) }))).toEqual(['customer:what_happened']);
    expect(asked(kase([c('damage')], null, { kind: 'damage', statement: said([c('damage')], { text: '' }) }))).toEqual(['customer:what_is_damaged']);
  });
});

test('no word about who is right, no score, no clock and no database', () => {
  const code = readFileSync(resolve(import.meta.dirname, '../../services/dispute/sheet.js'), 'utf8');
  expect(code).not.toMatch(/winner|guilty|\blie\b|percent|score|confidence|new Date\(|Date\.now|mongoose/i);
});
