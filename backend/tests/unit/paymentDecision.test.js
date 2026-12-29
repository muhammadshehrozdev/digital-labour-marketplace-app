// Module 9: an admin's decision about a disputed payment record (Booking.payments[].decision) in the balance and in the worker's earnings.
// The status of the record is never changed: Module 8's record would then rightly say "changed" (tests/unit/caseRecord.test.js).
import { describe, test, expect } from 'vitest';
import { earningsByMonth, effectivePayment, paymentSummary } from '../../services/wage/paymentSummary.js';

const pay = (amount, status, extra = {}) => ({ _id: `p${amount}`, kind: 'final', amount, status, paidOn: '2027-01-10', ...extra });
const decided = (result, amount = null) => ({ decision: { result, amount, at: new Date('2027-01-20T00:00:00Z'), caseCode: 'DC-2027-000001' } });
const booking = (...payments) => ({ _id: 'b1', code: 'BK-2027-000001', skillId: 'x', status: 'completed', completedAt: new Date('2027-01-10T08:00:00Z'), terms: { agreed: { total: 3000 } }, payments });
const NOW = new Date('2027-01-25T00:00:00Z');

describe('the balance with a decision', () => {
  test.each([
    ['received', null, { state: 'paid', confirmedPaid: 3000, disputed: 0, balance: 0 }],
    ['not_received', null, { state: 'not_paid', confirmedPaid: 0, disputed: 0, balance: 3000 }],
    ['cannot_say', null, { state: 'not_paid', confirmedPaid: 0, disputed: 0, balance: 3000 }],
    ['other_amount', 1800, { state: 'part_paid', confirmedPaid: 1800, disputed: 0, balance: 1200 }],
  ])('%s', (result, amount, expected) => {
    expect(paymentSummary(booking(pay(3000, 'disputed', decided(result, amount))))).toMatchObject({ ...expected, awaiting: 0, records: 1 });
  });
  test('another disputed record without a decision is still an open question', () => {
    expect(paymentSummary(booking(pay(2000, 'disputed', decided('received')), pay(1000, 'disputed')))).toMatchObject({ state: 'has_dispute', confirmedPaid: 2000, disputed: 1000 });
  });
  test('money for materials that was decided is not the price', () => {
    expect(paymentSummary(booking(pay(700, 'disputed', { kind: 'materials', ...decided('received') })))).toMatchObject({ state: 'not_paid', confirmedPaid: 0, materials: { confirmed: 700, awaiting: 0, disputed: 0 } });
  });
  test('without a decision nothing changes: null, undefined and an empty one', () => {
    const plain = paymentSummary(booking(pay(3000, 'disputed'), pay(500, 'confirmed'), pay(200, 'awaiting_confirmation')));
    expect(plain).toMatchObject({ state: 'has_dispute', confirmedPaid: 500, disputed: 3000, awaiting: 200 });
    for (const decision of [null, undefined, {}]) expect(paymentSummary(booking(pay(3000, 'disputed', { decision }), pay(500, 'confirmed', { decision }), pay(200, 'awaiting_confirmation', { decision })))).toEqual(plain);
  });
  test('the earnings use the same rule', () => {
    const month = (b) => earningsByMonth([b], { now: NOW }).months[0];
    expect(month(booking(pay(3000, 'disputed', decided('received'))))).toMatchObject({ month: '2027-01', confirmed: 3000, disputed: 0 });
    expect(month(booking(pay(3000, 'disputed', decided('other_amount', 1800))))).toMatchObject({ confirmed: 1800, disputed: 0 });
    for (const result of ['not_received', 'cannot_say']) expect(month(booking(pay(3000, 'disputed', decided(result))))).toMatchObject({ confirmed: 0, disputed: 0, awaiting: 0 });
    expect(month(booking(pay(3000, 'disputed')))).toMatchObject({ confirmed: 0, disputed: 3000 });
  });
  test('effectivePayment: what a record counts as', () => {
    const p = pay(3000, 'disputed');
    expect(effectivePayment(p)).toEqual({ status: 'disputed', amount: 3000 });
    expect(effectivePayment({ ...p, ...decided('other_amount', 10) })).toEqual({ status: 'confirmed', amount: 10 });
    expect(effectivePayment({ ...p, ...decided('cannot_say') })).toEqual({ status: 'not_counted', amount: 3000 });
  });
});
