// Module 9: the evaluation of the claim finder: one test run, frozen files, never a text in a report.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test, expect } from 'vitest';
import { MODEL_FILE } from '../../evaluation/claims/config.js';
import { HERE } from '../../evaluation/claims/dataset.js';
import { METHODS, buildReport, fingerprint, foundBy, printReport, testRefusal } from '../../evaluation/claims/evaluate.js';
import { checkClaimModel } from '../../services/dispute/claims/model.js';

const facts = {
  record: 'sealed', agreed: { version: 1, by: 'worker', amount: 3000, unit: 'job', quantity: 1, total: 3000, advance: null }, older: [], offers: [], payments: [],
  done: { customer: true, worker: true }, completion: 'both', noShow: { reported: false, answer: null }, contestedBy: null, cancelledBy: null, photos: 0,
};
const items = [
  { id: 'T1-worker-roman_urdu', situation: 'T1', by: 'worker', script: 'roman_urdu', text: '3000 tay thay, geheim wort, paise nahi mile', facts, person: { main: 'not_paid', claims: [{ kind: 'not_paid', amount: null, who: null, result: 'no_record' }, { kind: 'price', amount: 3000, who: null, result: 'same' }] } },
  { id: 'T2-customer-english', situation: 'T2', by: 'customer', script: 'english', text: 'We agreed on 5000 and the work is bad', facts, person: { main: 'bad_quality', claims: [{ kind: 'price', amount: 5000, who: null, result: 'different' }, { kind: 'bad_quality', amount: null, who: null, result: 'no_record' }] } },
];
const model = JSON.parse(readFileSync(join(HERE, 'models', MODEL_FILE), 'utf8'));

describe('the test run is refused', () => {
  const files = { 'a.js': '1', 'b.js': '2' };
  const ok = { frozen: { files }, files, commit: 'abc', existing: [] };
  test.each([
    ['without the freeze', { frozen: null }, /nothing is frozen/],
    ['after a change of a frozen file', { files: { ...files, 'b.js': '3' } }, /changed after the freeze: b\.js/],
    ['with uncommitted changes', { commit: 'abc+uncommitted-changes' }, /commit first/],
    ['without git', { commit: null }, /commit first/],
    ['a second time', { existing: ['SYNTHETIC-claims-test-x.json'] }, /ONCE/],
  ])('%s', (_, change, message) => expect(testRefusal({ ...ok, ...change })).toMatch(message));
  test('and only then not', () => expect(testRefusal(ok)).toBe(null));
});

describe('the report', () => {
  const report = buildReport({ items, found: foundBy(items, model), protocol: 'unit test', commit: 'abc', started: new Date(0) });
  test('all methods, with and without the card, with the main measure and the wrong "something else"', () => {
    expect(Object.keys(report.methods)).toEqual(METHODS);
    expect(Object.keys(report.withoutCard)).toEqual(['rules', 'model', 'both']);
    expect(report.methods.rules.complete.f1).toBe(1);
    expect(report.methods.card.complete.f1).toBeLessThan(1);
    expect(report.differences.rulesMinusCard.value).toBeGreaterThan(0);
    expect(report.hypotheses.map((h) => h.id)).toEqual(['H1', 'H2', 'H3']);
    expect(report.synthetic).toBe(true);
  });
  test('it holds ids, labels and counts, never a text or a found word; nor does the output', () => {
    const lines = [];
    printReport(report, (line) => lines.push(line));
    for (const out of [JSON.stringify(report), lines.join('\n')]) for (const secret of ['geheim', 'tay thay', 'work is bad', 'agreed on']) expect(out).not.toContain(secret);
    expect(lines.join('\n')).toContain('SYNTHETIC');
    expect(report.statements.map((s) => s.id)).toEqual(items.map((i) => i.id));
  });
});

describe('the freeze', () => {
  test('the model file is the trained one and can be used', () => {
    expect(checkClaimModel(model).trainedOn).toMatchObject({ file: 'dev.csv', synthetic: true, statements: 720 });
    expect(MODEL_FILE).toBe(`claims-${model.modelId}.json`);
  });
  test('at most one test result exists', () => {
    const dir = join(HERE, 'results');
    const results = existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith('SYNTHETIC-claims-test-')) : [];
    expect(results.length).toBeLessThanOrEqual(1);
  });
});
