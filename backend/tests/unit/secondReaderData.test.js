// Module 9, second reader: the new training data and its checks.
// Invented sentences only; no test prints a sentence of the set.
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { PARTS, TRAINING_TARGETS, checkTraining, trainingCaseErrors, withoutClaimErrors } from '../../evaluation/claims/second-reader/data.js';
import { run } from '../../evaluation/claims/second-reader/checkTraining.js';

const words = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'red', 'blue', 'green', 'white', 'black', 'door', 'wall', 'pipe', 'lamp', 'roof'];
const urdu = ['دیوار', 'پائپ', 'دروازہ', 'بلب', 'چھت', 'لال', 'نیلا', 'سبز', 'سفید', 'کالا'];
let n = 0;
const sentence = (script) => { n += 1; const list = script === 'urdu' ? urdu : words; return `${Array.from({ length: 5 }, (_, i) => list[(n * (i + 3) + i * i) % list.length]).join(' ')} ${'abcdefghij'[n % 10]}${'klmnopqrst'[Math.floor(n / 10) % 10]}`; };
const aCase = (id = 'T001', more = {}) => ({
  id, kind: 'payment', openedBy: 'worker', work: 'repair of a fan',
  people: {
    customer: { main: 'paid', claims: [{ kind: 'paid', amount: null, who: null }] },
    worker: { main: 'not_paid', claims: [{ kind: 'not_paid', amount: null, who: null }, { kind: 'finished', amount: null, who: null }] },
  },
  statements: ['customer', 'worker'].flatMap((by) => ['english', 'roman_urdu', 'urdu', 'mixed'].map((script) => ({ by, script, text: sentence(script), tags: ['unusual'] }))),
  ...more,
});

describe('one new case', () => {
  test('a right case has no error; it needs no facts and no results', () => expect(trainingCaseErrors(aCase())).toEqual([]));
  test.each([
    ['an id of the old set', { id: 'S001' }, /right id/],
    ['a card that this kind of case does not have', { people: { ...aCase().people, customer: { main: 'came', claims: [{ kind: 'came', amount: null, who: null }] } } }, /main must be/],
    ['an unknown tag', { statements: aCase().statements.map((s) => ({ ...s, tags: ['funny'] })) }, /unknown tag/],
    ['a missing statement', { statements: aCase().statements.slice(1) }, /0 statements instead of 1/],
    ['an amount that is not in the text', { people: { ...aCase().people, customer: { main: 'paid', claims: [{ kind: 'paid', amount: 3000, who: null }] } } }, /amount of paid is not there/],
    ['facts', { facts: {} }, /no facts/],
    ['a result', { people: { ...aCase().people, customer: { main: 'paid', claims: [{ kind: 'paid', amount: null, who: null, result: 'same' }] } } }, /no result/],
  ])('%s is an error', (_, change, message) => expect(trainingCaseErrors(aCase('T001', change)).join('\n')).toMatch(message));
  test('an error names ids, never a sentence', () => {
    const c = aCase('T001', { statements: aCase().statements.map((s) => ({ ...s, text: `geheim ${s.text} 03001234567` })) });
    const errors = trainingCaseErrors(c);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join('\n')).not.toContain('geheim');
  });
});

describe('a text without a claim', () => {
  test.each([
    ['a right one', { by: 'worker', script: 'english', text: 'please look at this for me' }, null],
    ['one word', { by: 'worker', script: 'english', text: 'hello' }, /2 to 40 words/],
    ['more than 40 words', { by: 'worker', script: 'english', text: 'word '.repeat(41).trim() }, /2 to 40 words/],
    ['the wrong letters', { by: 'worker', script: 'urdu', text: 'hello sir there' }, /Urdu letters/],
    ['a phone number', { by: 'customer', script: 'english', text: 'call me 0300 1234567' }, /contact/],
    ['no speaker', { script: 'english', text: 'hello sir' }, /by or script/],
  ])('%s', (_, entry, message) => {
    const errors = withoutClaimErrors(entry, 1);
    if (message) expect(errors.join('\n')).toMatch(message); else expect(errors).toEqual([]);
  });
});

describe('the whole set', () => {
  test('the parts give the numbers of the protocol', () => {
    expect(PARTS).toHaveLength(5);
    for (const p of PARTS) expect(Object.values(p).reduce((a, b) => a + b, 0)).toBe(20);
    for (const [kind, count] of Object.entries(TRAINING_TARGETS.kinds)) expect(PARTS.reduce((s, p) => s + p[kind], 0), kind).toBe(count);
  });
  test('nearly the same sentence is found, also against the older ones, with ids only', () => {
    const c = aCase('T001');
    const copy = { id: 'OLD-1', text: `${c.statements[0].text}` };
    const { errors } = checkTraining({ cases: [c], without: [], old: [copy] }, { partial: true });
    expect(errors).toEqual([`nearly the same sentence: T001-customer-english and OLD-1`]);
    const twice = checkTraining({ cases: [c], without: [{ id: 'N001', by: 'customer', script: 'english', text: c.statements[0].text }], old: [] }, { partial: true });
    expect(twice.errors).toHaveLength(1);
  });
  test('a target that is not met is an error only when the set is complete', () => {
    expect(checkTraining({ cases: [aCase()], without: [], old: [] }, { partial: true }).errors).toEqual([]);
    expect(checkTraining({ cases: [aCase()], without: [], old: [] }).errors.join('\n')).toMatch(/1 cases instead of 100/);
  });
});

describe('the program', () => {
  test('adds a file with cases, sorts them by id, deletes the file, and prints no sentence', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dlm-training-'));
    const lines = [];
    const opts = { dir, old: [], log: (l) => lines.push(l) };
    const add = (name, value, flag = '--add') => { const file = join(dir, name); writeFileSync(file, JSON.stringify(value)); return [run([flag, file], opts), file]; };
    const [first, file] = add('a.json', [aCase('T021')]);
    expect(first).toBe(0);
    expect(existsSync(file)).toBe(false);
    expect(add('b.json', [aCase('T001')])[0]).toBe(0);
    expect(JSON.parse(readFileSync(join(dir, 'cases-v1.json'), 'utf8')).cases.map((c) => c.id)).toEqual(['T001', 'T021']);
    const [again, kept] = add('c.json', [aCase('T001')]);
    expect(again).toBe(1);
    expect(existsSync(kept)).toBe(true); // a file with an error stays, so that it can be corrected
    expect(add('d.json', [{ by: 'customer', script: 'english', text: 'geheim hello my friend' }], '--add-without')[0]).toBe(0);
    expect(readFileSync(join(dir, 'without-claims-v1.csv'), 'utf8')).toContain('N001,N001,customer,english');
    expect(run([], opts)).toBe(0);
    expect(lines.join('\n')).toContain('2 cases');
    expect(lines.join('\n')).not.toContain('geheim');
    expect(lines.join('\n')).not.toContain(aCase().statements[0].text);
  });
  test('two writers at the same time do not lose a case: the second one waits for the lock', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dlm-training-'));
    writeFileSync(join(dir, 'a.json'), JSON.stringify([aCase('T001')]));
    writeFileSync(join(dir, '.lock'), String(Date.now()));
    expect(run(['--add', join(dir, 'a.json')], { dir, old: [], log: () => {}, waitMs: 50 })).toBe(1);
    expect(existsSync(join(dir, 'cases-v1.json'))).toBe(false);
  });
});
