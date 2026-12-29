// Module 9: the comparison of the website against the expected results of the synthetic set (npm run claims:check-gold). Claims and facts
// only: the statements file is never opened here.
import { describe, test, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { goldDifferences } from '../../evaluation/claims/checkGold.js';

const facts = {
  record: 'sealed', agreed: { version: 1, by: 'customer', amount: 3000, unit: 'job', quantity: 1, total: 3000, advance: null }, older: [], offers: [], payments: [],
  done: { customer: true, worker: true }, completion: 'both', noShow: { reported: false, answer: null }, contestedBy: null, cancelledBy: null, photos: 0,
};
const person = (...claims) => ({ main: null, claims: claims.map(([kind, amount, result]) => ({ kind, amount, who: null, result })) });

describe('goldDifferences', () => {
  test('no difference when the labels follow the guide', () => {
    expect(goldDifferences([{ id: 'S001', facts, people: { customer: person(['price', 2500, 'different']), worker: person(['price', 3000, 'same'], ['came', null, 'same']) } }])).toEqual({ claims: 3, differences: [] });
  });
  test('names the case, the person and the claim; never more', () => {
    const { differences } = goldDifferences([{ id: 'S002', facts, people: { customer: person(['paid', 3000, 'same']), worker: person(['came', null, 'same']) } }]);
    expect(differences).toEqual([{ id: 'S002', by: 'customer', kind: 'paid', expected: 'same', got: 'no_record', why: 'no_payment' }]);
  });
  const file = resolve(import.meta.dirname, '../../evaluation/claims/benchmark/situations-v1.json');
  const complete = existsSync(resolve(import.meta.dirname, '../../evaluation/claims/benchmark/split-v1.json'));
  test.skipIf(!complete)('all 150 cases of the set', () => {
    const { claims, differences } = goldDifferences(JSON.parse(readFileSync(file, 'utf8')).situations);
    expect(claims).toBeGreaterThan(450);
    expect(differences).toEqual([]);
  });
  test('the script never reads the statements', () => {
    expect(readFileSync(resolve(import.meta.dirname, '../../evaluation/claims/checkGold.js'), 'utf8')).not.toMatch(/statements|loadSet|parseStatements|FILES\.(dev|test)/);
  });
});
