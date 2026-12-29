// Module 8: which entries a booking should have, and what is in them (services/record/events.js, a pure function).
import { describe, test, expect } from 'vitest';
import { recordEvents } from '../../services/record/events.js';
import { PEOPLE, at, emptyBooking, fullBooking, makeLedger, terms } from '../helpers/recordLedger.js';

const eventsOf = (steps) => recordEvents(steps.b, steps.ledger.db.photos.get(steps.b.code), PEOPLE);
const keys = (steps) => eventsOf(steps).map((e) => e.key);
const one = (steps, key) => eventsOf(steps).find((e) => e.key === key);

describe('recordEvents', () => {
  test('a booking with everything: every row of the table, in the order of time', () => {
    const steps = fullBooking();
    expect(keys(steps)).toEqual([
      'offer:1', 'agreement:1', 'photo_added:64b000000000000000000051', 'photo_added:64b000000000000000000052', 'photo_added:64b000000000000000000053',
      'photo_added:64b000000000000000000054', 'payment:64b000000000000000000071:confirmed', 'work_done:worker', 'work_done:customer', 'closed',
    ]);
  });

  test('the agreement: seven parts with plain values', () => {
    const e = one(fullBooking(), 'agreement:1');
    expect(e).toMatchObject({ kind: 'agreement', version: 1, eventAt: at(2) });
    expect(e.content).toEqual({
      people: { customer: { id: '64b000000000000000000001', name: 'Sara K.' }, worker: { id: '64b000000000000000000002', workerId: 'DLM-2026-0001', name: 'Bilal Ahmed' } },
      work: { skillId: 'elec_wiring', skillName: 'House wiring', category: 'electrical_solar', taskType: null, jobCode: null, description: 'دو کمروں کی وائرنگ' },
      when: { day: '2027-01-10', slot: 'morning', duration: 'one_day' },
      place: { city: 'Islamabad', area: 'G-9 Markaz' },
      price: { amount: 3000, unit: 'job', quantity: 1, total: 3000, advance: 500 },
      conditions: { materials: 'customer_buys', paymentTiming: 'after_work', paymentMethod: 'cash', visitCharge: null, extraWork: 'new_price_first', note: '' },
      consent: { version: 1, offeredBy: 'customer', offeredAt: at(0).toISOString(), agreedBy: 'worker', agreedAt: at(2).toISOString() },
    });
  });

  test('the offer has its price, its conditions and the press; a payment never has the note', () => {
    const steps = fullBooking();
    expect(one(steps, 'offer:1').content).toEqual({
      price: { amount: 3000, unit: 'job', quantity: 1, total: 3000, advance: 500 },
      conditions: { materials: 'customer_buys', paymentTiming: 'after_work', paymentMethod: 'cash', visitCharge: null, extraWork: 'new_price_first', note: '' },
      step: { by: 'customer', at: at(0).toISOString() },
    });
    const payment = one(steps, 'payment:64b000000000000000000071:confirmed');
    expect(payment.content).toEqual({ payment: { id: '64b000000000000000000071', kind: 'final', amount: 2500, method: 'cash', paidOn: '2027-01-10', recordedBy: 'customer', answer: 'confirmed', answeredAt: at(32).toISOString(), reason: null } });
    expect(JSON.stringify(eventsOf(steps))).not.toContain('a private note');
  });

  test('two versions: both offers and both agreements, from the history', () => {
    const steps = makeLedger().offer(0, 'customer').accept(1).agree(2, 'worker').offer(3, 'worker', { amount: 3500, total: 3500 }).agree(4, 'customer');
    expect(keys(steps)).toEqual(['offer:1', 'agreement:1', 'offer:2', 'agreement:2']);
    expect(one(steps, 'agreement:1').content.price.amount).toBe(3000);
    expect(one(steps, 'agreement:2').content.price.amount).toBe(3500);
    expect(one(steps, 'agreement:2').content.consent).toMatchObject({ version: 2, offeredBy: 'worker', agreedBy: 'customer' });
  });

  test('never accepted: only the offer, not the closing', () => {
    const steps = makeLedger().offer(0, 'customer');
    Object.assign(steps.b, { status: 'expired', outcome: 'expired', closedAt: at(48) });
    expect(keys(steps)).toEqual(['offer:1']);
    expect(recordEvents(emptyBooking({ status: 'declined', closedAt: at(3) }), [], PEOPLE)).toEqual([]);
  });

  test('photos: added, removed, expired', () => {
    const steps = makeLedger().accept(1).photo(2, 'worker', 'before', 1).photo(3, 'customer', 'before', 2).removePhoto(4, 1, 'worker', 'own').removePhoto(5, 2, 'system', 'time_over', 'expired');
    expect(keys(steps)).toEqual(['photo_added:64b000000000000000000051', 'photo_added:64b000000000000000000052', 'photo_removed:64b000000000000000000051', 'photo_expired:64b000000000000000000052']);
    expect(one(steps, 'photo_added:64b000000000000000000051').content.photo).toEqual({ id: '64b000000000000000000051', stage: 'before', by: 'worker', at: at(2).toISOString(), sha256: '1'.repeat(64), width: 800, height: 600, size: 90000 });
    expect(one(steps, 'photo_removed:64b000000000000000000051').content.photo).toEqual({ id: '64b000000000000000000051', stage: 'before', by: 'worker', reason: 'own', at: at(4).toISOString() });
  });

  test('a dispute decided after the closing gives both entries; one that closes the booking too', () => {
    const later = makeLedger().accept(1).close(2, { status: 'cancelled', outcome: 'cancelled_by_worker_late', method: null }).decide(30, { type: 'cancellation_fault', decision: 'no_fault', status: 'cancelled', outcome: 'closed_no_fault' });
    expect(keys(later)).toEqual(['closed', 'dispute_decided']);
    expect(one(later, 'dispute_decided').content).toEqual({ result: { type: 'cancellation_fault', decision: 'no_fault', status: 'cancelled', outcome: 'closed_no_fault' } });
    const same = makeLedger().accept(1).decide(9, { type: 'completion_contested', decision: 'work_done', status: 'completed', outcome: 'completed' }).close(9, { method: 'admin' });
    expect(keys(same)).toEqual(['dispute_decided', 'closed']);
    expect(one(same, 'closed').content).toEqual({ result: { status: 'completed', outcome: 'completed', completionMethod: 'admin', at: at(9).toISOString() } });
  });

  test('a price that only `terms` knows still gives its two steps', () => {
    const steps = makeLedger().accept(1);
    steps.b.terms = { ...terms({ amount: 900 }), status: 'agreed', version: 4, agreed: { ...terms({ amount: 900 }), version: 4, agreedAt: at(5) } };
    expect(keys(steps)).toEqual(['agreement:4', 'offer:4']); // the offer has no date: it comes last
    expect(one(steps, 'agreement:4').content.consent).toEqual({ version: 4, offeredBy: null, offeredAt: null, agreedBy: null, agreedAt: at(5).toISOString() });
  });

  test('damaged data gives no error', () => {
    expect(() => recordEvents({ code: 'x', acceptedAt: 'rubbish', termsHistory: [{}, null], payments: [null, { status: 'confirmed' }] }, [null, {}], {})).not.toThrow();
  });
});
