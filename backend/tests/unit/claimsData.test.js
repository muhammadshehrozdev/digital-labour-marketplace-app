// Module 9: the checker of the synthetic set (evaluation/claims/checkData.js) and the split. Only made-up examples of this file are
// used here; no test reads a sentence of the set, and no message of the checker ever holds one.
import { describe, test, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FIRST_LINE, checkSet, parseStatements, statementId, toStatementsCsv } from '../../evaluation/claims/dataset.js';
import { splitSituations } from '../../evaluation/claims/split.js';

const SCRIPTS = ['english', 'roman_urdu', 'urdu', 'mixed'];
const WORD = { english: 'alpha', roman_urdu: 'beta', urdu: 'الف', mixed: 'gamma' };
const facts = (extra = {}) => ({
  record: 'sealed', agreed: { version: 1, by: 'customer', amount: 3000, unit: 'job', quantity: 1, total: 3000, advance: 500 }, older: [], offers: [],
  payments: [{ id: 'p1', kind: 'final', amount: 3000, by: 'customer', state: 'disputed' }], done: { customer: true, worker: true }, completion: 'both',
  noShow: { reported: false, answer: null }, contestedBy: null, cancelledBy: null, photos: 0, ...extra,
});
// distinct words per case, person and way of writing, so that nothing looks like a near duplicate
const say = (n, by, script, amount) => Array.from({ length: 9 }, (_, i) => `${WORD[script]}${by}${n}x${i}`.replace(/\d/g, (d) => 'abcdefghij'[d])).join(' ') + ` ${amount}`;
function situation(n = 1, change = {}) {
  const claims = (kind) => [{ kind, amount: 3000, who: null, result: 'no_record' }];
  return {
    id: `S${String(n).padStart(3, '0')}`, kind: 'payment', openedBy: 'worker', work: 'fan repair', facts: facts(),
    people: { customer: { main: 'paid', claims: claims('paid') }, worker: { main: 'not_paid', claims: claims('not_paid') } },
    statements: ['customer', 'worker'].flatMap((by) => SCRIPTS.map((script) => ({ by, script, text: say(n, by, script, '3000'), tags: [] }))),
    ...change,
  };
}
const errorsOf = (list, options) => checkSet(list, options).errors.join('\n');
const withFacts = (f) => situation(1, { facts: facts(f) });
const change = (f) => { const s = situation(); f(s); return s; };

describe('one case', () => {
  test('a good case has no error', () => {
    expect(errorsOf([situation()], { partial: true })).toBe('');
  });
  test.each([
    ['an unknown kind', change((s) => { s.kind = 'other'; }), /kind/],
    ['an unknown claim', change((s) => { s.people.worker.claims[0].kind = 'late'; s.people.worker.main = null; }), /unknown claim/],
    ['a main claim that is no card of this kind', change((s) => { s.people.worker.main = 'came'; s.people.worker.claims.push({ kind: 'came', amount: null, who: null, result: 'same' }); }), /main/],
    ['a main claim that is not one of the claims', change((s) => { s.people.worker.main = 'price'; }), /main/],
    ['the same claim twice', change((s) => { s.people.worker.claims.push({ ...s.people.worker.claims[0] }); }), /twice/],
    ['five claims', change((s) => { for (const kind of ['price', 'came', 'finished', 'behaviour']) s.people.worker.claims.push({ kind, amount: null, who: null, result: 'no_record' }); }), /1 to 4/],
    ['an amount on a claim without one', change((s) => { s.people.worker.claims.push({ kind: 'came', amount: 100, who: null, result: 'same' }); }), /no amount/],
    ['who on another claim', change((s) => { s.people.worker.claims[0].who = 'me'; }), /who/],
    ['an unknown result', change((s) => { s.people.worker.claims[0].result = 'maybe'; }), /result/],
    ['a statement that is missing', change((s) => { s.statements.pop(); }), /worker.mixed/],
    ['a statement twice', change((s) => { s.statements.push(s.statements[0]); }), /customer.english/],
    ['a script that is not used', change((s) => { s.statements[0].script = 'french'; }), /script/],
    ['an unknown tag', change((s) => { s.statements[0].tags = ['funny']; }), /tag/],
    ['an amount that is not in the text', change((s) => { s.statements[0].text = s.statements[0].text.replace('3000', '3500'); }), /amount/],
    ['a phone number', change((s) => { s.statements[0].text += ' 0300 1234567'; }), /contact/],
    ['no Urdu letters in an Urdu statement', change((s) => { s.statements[2].text = 'nine words that are only in latin letters 3000'; }), /Urdu/],
    ['too long', change((s) => { s.statements[0].text = `${'word '.repeat(110)} 3000`; }), /500/],
  ])('%s is an error', (_name, s, message) => {
    expect(errorsOf([s], { partial: true })).toMatch(message);
  });
  test('an amount in words needs the tag; Urdu digits and commas count as digits', () => {
    const s = change((x) => { x.statements[0].text = x.statements[0].text.replace('3000', 'three thousand'); });
    expect(errorsOf([s], { partial: true })).toMatch(/amount_in_words/);
    s.statements[0].tags = ['amount_in_words'];
    s.statements[1].text = s.statements[1].text.replace('3000', '3,000');
    s.statements[2].text = s.statements[2].text.replace('3000', '۳۰۰۰');
    expect(errorsOf([s], { partial: true })).toBe('');
  });
  test.each([
    ['a contest without the press of the other person', { contestedBy: 'customer', completion: null, done: { customer: false, worker: false } }, /contest/],
    ['a cancellation after "Work done"', { cancelledBy: 'worker' }, /cancel/],
    ['a no-show after "Work done"', { noShow: { reported: true, answer: null } }, /no-show/],
    ['an answer without a report', { noShow: { reported: false, answer: 'admit' } }, /no-show/],
    ['completed by both without both presses', { done: { customer: true, worker: false } }, /completion/],
    ['a wrong total', { agreed: { version: 1, by: 'customer', amount: 3000, unit: 'day', quantity: 2, total: 3000, advance: null } }, /total/],
    ['a version twice', { offers: [{ version: 1, by: 'worker', amount: 4000, unit: 'job', quantity: 1, total: 4000 }] }, /version/],
    ['older versions without an agreement', { agreed: null, older: [{ version: 1, by: 'customer', amount: 3000, unit: 'job', quantity: 1, total: 3000, advance: null }] }, /older/],
    ['a record that is not sealed', { record: 'changed' }, /record/],
    ['no payment that fits a payment case', { payments: [{ id: 'p1', kind: 'final', amount: 3000, by: 'customer', state: 'confirmed' }] }, /payment/],
  ])('facts: %s is an error', (_name, f, message) => {
    expect(errorsOf([withFacts(f)], { partial: true })).toMatch(message);
  });
});

describe('many cases', () => {
  test('a message never holds a sentence, only ids and counts', () => {
    const bad = change((s) => { s.statements.forEach((x) => { x.text = 'SECRETWORD 77 0300 1234567 other@example.com'; }); });
    const result = checkSet([bad, situation(2)], { partial: true });
    expect(result.errors.length).toBeGreaterThan(3);
    expect(JSON.stringify(result)).not.toMatch(/SECRETWORD|other@|1234567/);
  });
  test('two nearly equal sentences are found, also between cases', () => {
    const two = situation(2);
    two.statements[0].text = situation(1).statements[0].text;
    expect(errorsOf([situation(1), two], { partial: true })).toMatch(/S001-customer-english.*S002-customer-english/);
  });
  test('the targets are warnings in a part and errors in the whole set', () => {
    const part = checkSet([situation()], { partial: true });
    expect(part.errors).toEqual([]);
    const whole = checkSet([situation()], { partial: false });
    expect(whole.errors.join('\n')).toMatch(/150/);
    expect(whole.errors.join('\n')).toMatch(/behaviour/);
  });
  test('statements to CSV and back: the first line says synthetic, quotes and commas survive', () => {
    const s = situation();
    s.statements[0].text = 'he said "no", then 3000';
    const rows = s.statements.map((x) => ({ id: statementId(s.id, x.by, x.script), situation: s.id, ...x }));
    const csv = toStatementsCsv(rows);
    expect(csv.startsWith(`${FIRST_LINE}\nid,situation,by,script,text,tags\n`)).toBe(true);
    expect(FIRST_LINE).toBe('# SYNTHETIC: written for this project, not collected from people.');
    expect(parseStatements(csv)).toEqual(rows);
  });
});

describe('the split', () => {
  const kinds = { payment: 35, quality: 25, overcharge: 20, damage: 15, behaviour: 15, completion_contested: 15, no_show_contested: 10, cancellation_fault: 15 };
  const list = Object.entries(kinds).flatMap(([kind, n]) => Array.from({ length: n }, () => kind)).map((kind, i) => ({ id: `S${String(i + 1).padStart(3, '0')}`, kind }));
  test('90 and 60 cases, 60% of every kind, whole cases, the same every time', () => {
    const { dev, test: held } = splitSituations(list);
    expect([dev.length, held.length, new Set([...dev, ...held]).size]).toEqual([90, 60, 150]);
    const kindOf = new Map(list.map((s) => [s.id, s.kind]));
    for (const [kind, n] of Object.entries(kinds)) expect(dev.filter((id) => kindOf.get(id) === kind)).toHaveLength(n * 0.6);
    expect(splitSituations([...list].reverse())).toEqual({ dev, test: held });
    expect(dev).toEqual([...dev].sort());
  });
});

// The set itself, when it is there: only counts and labels are checked, and no sentence can appear in a failed test.
const BENCH = resolve(import.meta.dirname, '../../evaluation/claims/benchmark');
describe.runIf(existsSync(resolve(BENCH, 'split-v1.json')))('the synthetic set in Git', () => {
  test('150 cases, 1,200 statements, no error', () => {
    const cases = JSON.parse(readFileSync(resolve(BENCH, 'situations-v1.json'), 'utf8')).situations;
    const rows = parseStatements(readFileSync(resolve(BENCH, 'statements-v1.csv'), 'utf8'));
    const byCase = Map.groupBy(rows, (r) => r.situation);
    const result = checkSet(cases.map((s) => ({ ...s, statements: byCase.get(s.id) ?? [] })), { partial: false });
    expect(result.errors.length).toBe(0);
    expect([cases.length, rows.length]).toEqual([150, 1200]);
  });
  test('the ids of the split are the ones the seed gives', () => {
    const cases = JSON.parse(readFileSync(resolve(BENCH, 'situations-v1.json'), 'utf8')).situations;
    const { dev, test: held } = JSON.parse(readFileSync(resolve(BENCH, 'split-v1.json'), 'utf8'));
    expect({ dev, test: held }).toEqual(splitSituations(cases));
  });
});
