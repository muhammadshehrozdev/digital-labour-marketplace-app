// Module 9: the list of claims (config/claims.js).
import { describe, test, expect } from 'vitest';
import { CASE_CARDS, CLAIMS, CLAIM_KINDS, LIVE_CLAIM_METHOD, MONEY_CLAIMS, NEW_CASE_KINDS, OLD_CASE_KINDS } from '../../config/claims.js';
import { DISPUTE_TYPES } from '../../config/bookingRules.js';

describe('the claims', () => {
  test('14 kinds', () => expect(CLAIM_KINDS).toHaveLength(14));
  test('three pairs of opposites, both ways; who only for cancelled', () => {
    expect(CLAIM_KINDS.filter((k) => CLAIMS[k].opposite).map((k) => [k, CLAIMS[k].opposite])).toEqual([['paid', 'not_paid'], ['not_paid', 'paid'], ['came', 'not_came'], ['not_came', 'came'], ['finished', 'not_finished'], ['not_finished', 'finished']]);
    expect([...MONEY_CLAIMS]).toEqual(['price', 'asked_more', 'extra_cost', 'paid', 'not_paid']);
    expect(CLAIM_KINDS.filter((k) => CLAIMS[k].value === 'who')).toEqual(['cancelled']);
  });
  test('the cards of every kind of case are claims', () => {
    for (const kind of [...NEW_CASE_KINDS, ...OLD_CASE_KINDS]) {
      for (const card of CASE_CARDS[kind]) expect(CLAIM_KINDS).toContain(card);
    }
    expect([...OLD_CASE_KINDS]).toEqual([...DISPUTE_TYPES]);
    expect(Object.keys(CASE_CARDS)).toHaveLength(8);
  });
  test('the website runs the rules (the choice of another method is a later decision)', () => {
    expect(LIVE_CLAIM_METHOD).toBe('rules');
  });
});
