// Module 9: one claim against the facts of a booking (services/dispute/facts.js, compare.js). The table of the label guide, its two
// principles as a property over thousands of made-up facts, and the facts of a real booking object.
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CLAIM_KINDS } from '../../config/claims.js';
import { caseFacts } from '../../services/dispute/facts.js';
import { compareClaim } from '../../services/dispute/compare.js';
import { seededRandom } from '../../evaluation/skill-extraction/metrics.js';
import { at, fullBooking, makeLedger } from '../helpers/recordLedger.js';

const v = (version, amount, extra = {}) => ({ version, by: 'customer', amount, unit: 'job', quantity: 1, total: amount, advance: null, ...extra });
const AGREED = v(1, 3000, { advance: 500 });
const make = (extra = {}) => ({
  record: 'sealed', agreed: AGREED, older: [], offers: [], payments: [], done: { customer: false, worker: false }, completion: null,
  noShow: { reported: false, answer: null }, contestedBy: null, cancelledBy: null, photos: 0, ...extra,
});
const pay = (amount, by, state, extra = {}) => ({ id: `p${amount}${by}${state}`, kind: 'final', amount, by, state, decided: null, ...extra });
const claim = (kind, amount = null, who = null) => ({ kind, amount, who });
const ask = (by, c, facts) => compareClaim(c, by, make(facts));

describe('the worked examples (agreed: version 1, 3000 for the job, advance 500)', () => {
  test.each([
    ['customer', claim('price', 3000), {}, 'same', 'agreed_amount'],
    ['customer', claim('price', 2500), {}, 'different', 'agreed_amount'],
    ['customer', claim('price', 2500), { agreed: null }, 'no_record', 'nothing_agreed'],
    ['worker', claim('price'), {}, 'no_record', 'no_amount'],
    ['worker', claim('price', 500), {}, 'same', 'agreed_amount'],
    ['customer', claim('price', 3000), { agreed: v(2, 3500), older: [AGREED] }, 'same', 'older_version'],
    ['customer', claim('asked_more', 5000), {}, 'no_record', 'said_outside'],
    ['customer', claim('asked_more', 5000), { offers: [v(2, 5000, { by: 'worker' })] }, 'same', 'offer_in_app'],
    ['customer', claim('paid', 3000), { payments: [pay(3000, 'customer', 'confirmed')] }, 'same', 'confirmed_payment'],
    ['customer', claim('paid', 3000), { payments: [pay(3000, 'customer', 'waiting')] }, 'no_record', 'not_confirmed_or_other_amount'],
    ['customer', claim('paid', 3000), { payments: [pay(500, 'customer', 'confirmed', { kind: 'advance' }), pay(2500, 'customer', 'confirmed')] }, 'same', 'confirmed_payment'],
    ['worker', claim('paid', 1000), { payments: [pay(3000, 'customer', 'confirmed')] }, 'different', 'own_payment_record'],
    ['worker', claim('not_paid'), { payments: [pay(3000, 'customer', 'confirmed')] }, 'different', 'own_payment_record'],
    ['worker', claim('not_paid'), { payments: [pay(500, 'customer', 'confirmed', { kind: 'advance' })] }, 'no_record', 'part_or_not_confirmed'],
    ['worker', claim('not_paid', 3000), { payments: [pay(3000, 'customer', 'disputed')] }, 'no_record', 'part_or_not_confirmed'],
    ['worker', claim('came'), { done: { customer: true, worker: true } }, 'same', 'other_pressed_done'],
    ['worker', claim('came'), { done: { customer: false, worker: true } }, 'no_record', 'nobody_confirmed'],
    ['customer', claim('not_came'), { done: { customer: true, worker: true } }, 'different', 'own_press_done'],
    ['customer', claim('not_came'), { noShow: { reported: true, answer: 'admit' } }, 'same', 'other_admitted'],
    ['customer', claim('not_came'), { noShow: { reported: true, answer: null } }, 'no_record', 'nobody_confirmed'],
    ['customer', claim('not_finished'), { done: { customer: true, worker: true }, completion: 'both' }, 'different', 'own_press_done'],
    ['customer', claim('not_finished'), { done: { customer: false, worker: true }, completion: 'auto' }, 'no_record', 'nobody_confirmed'],
    ['customer', claim('cancelled', null, 'other'), { cancelledBy: 'worker' }, 'same', 'cancelled'],
    ['customer', claim('cancelled', null, 'other'), { cancelledBy: 'customer' }, 'different', 'cancelled'],
    ['customer', claim('bad_quality'), { photos: 2 }, 'no_record', 'look_at_photos'],
    ['customer', claim('price', 3000), { record: 'changed' }, 'not_checked', 'record_changed'],
  ])('%s, %j with %j: %s (%s)', (by, c, facts, result, why) => {
    expect(ask(by, c, facts)).toMatchObject({ result, why });
  });
});

describe('the other cells of the table', () => {
  test.each([
    // price: the total and the unit price of a daily price; a waiting offer does not count
    ['worker', claim('price', 6000), { agreed: v(1, 2000, { unit: 'day', quantity: 3, total: 6000 }) }, 'same', 'agreed_amount'],
    ['worker', claim('price', 2000), { agreed: v(1, 2000, { unit: 'day', quantity: 3, total: 6000 }) }, 'same', 'agreed_amount'],
    ['worker', claim('price', 5000), { offers: [v(2, 5000, { by: 'worker' })] }, 'different', 'agreed_amount'],
    // asked_more: the difference; an offer that was agreed later; a lower offer; an offer of the customer; nothing agreed before
    ['customer', claim('asked_more', 2000), { offers: [v(2, 5000, { by: 'worker' })] }, 'same', 'offer_in_app'],
    ['customer', claim('asked_more'), { agreed: v(2, 4000, { by: 'worker' }), older: [AGREED] }, 'same', 'offer_in_app'],
    ['worker', claim('asked_more', 5000), { offers: [v(2, 5000, { by: 'worker' })] }, 'same', 'offer_in_app'],
    ['customer', claim('asked_more', 4500), { offers: [v(2, 5000, { by: 'worker' })] }, 'no_record', 'said_outside'],
    ['customer', claim('asked_more'), { offers: [v(2, 2500, { by: 'worker' })] }, 'no_record', 'said_outside'],
    ['customer', claim('asked_more'), { offers: [v(2, 5000)] }, 'no_record', 'said_outside'],
    ['customer', claim('asked_more'), { agreed: null, offers: [v(1, 5000, { by: 'worker' })] }, 'no_record', 'said_outside'],
    // extra_cost
    ['worker', claim('extra_cost', 500), { agreed: v(2, 3500), older: [AGREED] }, 'same', 'higher_agreement'],
    ['worker', claim('extra_cost', 700), { agreed: v(2, 3500), older: [AGREED] }, 'no_record', 'said_outside'],
    ['worker', claim('extra_cost'), { agreed: v(2, 2500), older: [AGREED] }, 'no_record', 'said_outside'],
    ['worker', claim('extra_cost', 800), { payments: [pay(800, 'customer', 'confirmed', { kind: 'materials' })] }, 'same', 'confirmed_payment'],
    ['worker', claim('extra_cost', 1100), { payments: [pay(800, 'customer', 'confirmed', { kind: 'materials' }), pay(300, 'customer', 'confirmed', { kind: 'extra_work' })] }, 'same', 'confirmed_payment'],
    ['worker', claim('extra_cost', 800), { payments: [pay(800, 'worker', 'waiting', { kind: 'materials' })] }, 'no_record', 'said_outside'],
    // paid
    ['customer', claim('paid'), { payments: [pay(500, 'customer', 'confirmed')] }, 'same', 'confirmed_payment'],
    ['customer', claim('paid', 2000), { payments: [pay(500, 'customer', 'confirmed')] }, 'no_record', 'not_confirmed_or_other_amount'],
    ['customer', claim('paid', 200), { payments: [pay(500, 'customer', 'confirmed')] }, 'no_record', 'not_confirmed_or_other_amount'],
    ['customer', claim('paid', 3000), {}, 'no_record', 'no_payment'],
    ['worker', claim('paid', 1000), { payments: [pay(3000, 'worker', 'disputed')] }, 'different', 'own_payment_record'],
    ['worker', claim('paid', 2500), { payments: [pay(2000, 'customer', 'confirmed'), pay(1000, 'customer', 'confirmed', { kind: 'materials' })] }, 'no_record', 'not_confirmed_or_other_amount'], // materials do not count against him
    ['worker', claim('paid', 3500), { payments: [pay(3000, 'customer', 'confirmed')] }, 'no_record', 'not_confirmed_or_other_amount'],
    // not_paid
    ['customer', claim('not_paid'), { payments: [pay(3000, 'customer', 'waiting')] }, 'different', 'own_payment_record'],
    ['worker', claim('not_paid', 700), { agreed: null, payments: [pay(700, 'customer', 'confirmed')] }, 'different', 'own_payment_record'],
    ['worker', claim('not_paid', 900), { agreed: null, payments: [pay(700, 'customer', 'confirmed')] }, 'no_record', 'part_or_not_confirmed'],
    ['worker', claim('not_paid'), { agreed: null, payments: [pay(700, 'customer', 'confirmed')] }, 'no_record', 'part_or_not_confirmed'],
    // a decision of an admin is the word of neither person: it never confirms a claim, and its amount is never the recorder's own
    ['customer', claim('paid', 3000), { payments: [pay(3000, 'customer', 'confirmed', { decided: 'received', recorded: 3000 })] }, 'no_record', 'decided_before'],
    ['customer', claim('paid', 1800), { payments: [pay(1800, 'customer', 'confirmed', { decided: 'other_amount', recorded: 3000 })] }, 'no_record', 'decided_before'],
    ['customer', claim('paid', 2000), { payments: [pay(2000, 'customer', 'confirmed'), pay(1000, 'customer', 'confirmed', { decided: 'received', recorded: 1000 })] }, 'same', 'confirmed_payment'],
    ['worker', claim('extra_cost', 500), { payments: [pay(500, 'worker', 'confirmed', { kind: 'materials', decided: 'received', recorded: 500 })] }, 'no_record', 'decided_before'],
    ['worker', claim('not_paid'), { payments: [pay(3000, 'customer', 'confirmed', { decided: 'received', recorded: 3000 })] }, 'no_record', 'decided_before'],
    ['worker', claim('paid', 1000), { payments: [pay(3000, 'worker', 'confirmed', { decided: 'other_amount', recorded: 1000 })] }, 'no_record', 'decided_before'], // he wrote 1000; the 3000 are the admin's
    ['worker', claim('not_paid'), { payments: [pay(3000, 'worker', 'confirmed', { decided: 'other_amount', recorded: 1000 })] }, 'no_record', 'decided_before'],
    ['worker', claim('paid', 500), { payments: [pay(3000, 'worker', 'confirmed', { decided: 'other_amount', recorded: 1000 })] }, 'different', 'own_payment_record'],
    ['worker', claim('paid', 1000), { payments: [pay(3000, 'worker', 'not_counted', { decided: 'not_received', recorded: 3000 })] }, 'no_record', 'decided_before'],
    // came, not_came, finished, not_finished
    ['worker', claim('came'), { noShow: { reported: true, answer: 'admit' } }, 'different', 'own_admission'],
    ['customer', claim('came'), { noShow: { reported: true, answer: 'dispute' } }, 'different', 'own_report'],
    ['worker', claim('came'), { noShow: { reported: true, answer: 'dispute' } }, 'no_record', 'nobody_confirmed'],
    ['worker', claim('not_came'), { noShow: { reported: true, answer: 'dispute' } }, 'same', 'other_reported'],
    ['customer', claim('not_came'), { cancelledBy: 'worker' }, 'same', 'other_cancelled'],
    ['customer', claim('not_came'), { cancelledBy: 'customer' }, 'no_record', 'nobody_confirmed'],
    ['customer', claim('not_came'), { noShow: { reported: true, answer: 'no_answer' } }, 'no_record', 'nobody_confirmed'],
    ['worker', claim('finished'), { done: { customer: true, worker: false }, contestedBy: 'worker' }, 'different', 'own_contest'],
    ['customer', claim('finished'), { done: { customer: false, worker: true } }, 'same', 'other_pressed_done'],
    ['worker', claim('finished'), { noShow: { reported: true, answer: 'admit' } }, 'different', 'own_admission'],
    ['worker', claim('finished'), { done: { customer: false, worker: true }, contestedBy: 'customer' }, 'no_record', 'nobody_confirmed'],
    ['worker', claim('not_finished'), { done: { customer: false, worker: true }, contestedBy: 'customer' }, 'same', 'other_contested'],
    ['customer', claim('not_finished'), { done: { customer: false, worker: true }, contestedBy: 'customer' }, 'no_record', 'nobody_confirmed'],
    ['customer', claim('not_finished'), { noShow: { reported: true, answer: 'admit' } }, 'same', 'other_admitted'],
    // cancelled, and the claims that no record can show
    ['worker', claim('cancelled'), { cancelledBy: 'worker' }, 'same', 'cancelled'],
    ['worker', claim('cancelled', null, 'me'), { cancelledBy: 'customer' }, 'different', 'cancelled'],
    ['worker', claim('cancelled', null, 'me'), {}, 'no_record', 'not_cancelled'],
    ['customer', claim('wrong_time'), {}, 'no_record', 'look_at_day'],
    ['customer', claim('behaviour'), {}, 'no_record', 'not_in_records'],
    ['customer', claim('damage'), { photos: 0 }, 'no_record', 'no_photos'],
  ])('%s, %j with %j: %s (%s)', (by, c, facts, result, why) => {
    expect(ask(by, c, facts)).toMatchObject({ result, why });
  });
  test('refs point to the part of the record', () => {
    expect(ask('customer', claim('price', 2500)).refs).toEqual(['agreement']);
    expect(ask('customer', claim('price', 3000), { agreed: v(2, 3500), older: [AGREED] }).refs).toEqual(['agreement:1']);
    expect(ask('customer', claim('asked_more'), { offers: [v(2, 5000, { by: 'worker' })] }).refs).toEqual(['offer:2']);
    expect(ask('customer', claim('not_came'), { done: { customer: true, worker: true } }).refs).toEqual(['work_done:customer']);
    expect(ask('customer', claim('bad_quality'), { photos: 2 }).refs).toEqual(['photos']);
    expect(ask('customer', claim('wrong_time')).refs).toEqual(['day']);
  });
  test('only a sealed record is compared; every other state is the reason', () => {
    for (const record of ['changed', 'incomplete', 'waiting', 'none']) for (const kind of CLAIM_KINDS) expect(ask('worker', claim(kind, 3000), { record })).toEqual({ result: 'not_checked', why: `record_${record}`, refs: [] });
  });
  test('an unknown claim is an error, not an answer', () => {
    expect(() => ask('worker', claim('late'))).toThrow();
  });
});

// ---- the two principles, over made-up facts ----
const rand = seededRandom(77);
const pick = (xs) => xs[Math.floor(rand() * xs.length)];
const other = { customer: 'worker', worker: 'customer' };
const AMOUNTS = [500, 1000, 2500, 3000, 3500, 5000];
const DECIDED = { received: 'confirmed', other_amount: 'confirmed', not_received: 'not_counted', cannot_say: 'not_counted' };
// 'decided': the other person marked it as not right, and an admin has decided it
function payment(by, state, i) {
  const recorded = pick(AMOUNTS);
  const decided = state === 'decided' ? pick(Object.keys(DECIDED)) : null;
  return { ...pay(decided === 'other_amount' ? pick(AMOUNTS) : recorded, by, decided ? DECIDED[decided] : state, { decided, recorded }), id: `p${i}`, kind: pick(['advance', 'part', 'final', 'extra_work', 'materials']) };
}
const money = (by, states) => Array.from({ length: Math.floor(rand() * 4) }, (_, i) => payment(by, pick(states), i));

// facts that ONE person made alone: his offers, his unanswered or contradicted payments, his press, his report or his contest
function madeBy(person) {
  const pressed = rand() < 0.5;
  return make({
    agreed: null, offers: rand() < 0.5 ? [v(3, pick(AMOUNTS), { by: person })] : [], payments: money(person, ['waiting', 'disputed', 'decided']),
    done: { customer: pressed && person === 'customer', worker: pressed && person === 'worker' },
    noShow: { reported: person === 'customer' && !pressed && rand() < 0.6, answer: null }, contestedBy: !pressed && rand() < 0.3 ? person : null, photos: Math.floor(rand() * 3),
  });
}
const eachClaim = (f) => {
  for (let i = 0; i < 4000; i += 1) {
    const by = pick(['customer', 'worker']);
    const kind = pick(CLAIM_KINDS.filter((k) => !['cancelled', 'asked_more'].includes(k)));
    f(by, claim(kind, rand() < 0.7 ? pick(AMOUNTS) : null));
  }
};
describe('the two principles, for every claim except cancelled and asked_more', () => {
  test('1. facts that only the speaker made never give "same"', () => {
    eachClaim((by, c) => { const facts = madeBy(by); expect(compareClaim(c, by, facts).result, JSON.stringify([by, c, facts])).not.toBe('same'); });
  });
  test('2. facts that only the other person made, or no facts at all, never give "different"', () => {
    eachClaim((by, c) => {
      for (const facts of [madeBy(other[by]), make({ agreed: null })]) expect(compareClaim(c, by, facts).result, JSON.stringify([by, c, facts])).not.toBe('different');
    });
  });
  test('2. taking facts away never turns an answer into "different"', () => {
    eachClaim((by, c) => {
      const mine = madeBy(by);
      const full = { ...mine, agreed: AGREED, payments: [...mine.payments, ...money(other[by], ['confirmed'])] };
      if (compareClaim(c, by, full).result === 'different') return;
      for (const less of [{ ...full, payments: [] }, { ...full, agreed: null, older: [], payments: [] }, make({ agreed: null })]) expect(compareClaim(c, by, less).result, JSON.stringify([by, c, full])).not.toBe('different');
    });
  });
});

describe('the facts of a booking', () => {
  test('a finished booking with everything', () => {
    const { b, ledger } = fullBooking();
    const facts = caseFacts(b, { photos: [...ledger.db.photos.values()].flat(), checkState: 'sealed' });
    expect(facts).toEqual({
      record: 'sealed', agreed: { version: 1, by: 'customer', amount: 3000, unit: 'job', quantity: 1, total: 3000, advance: 500 }, older: [], offers: [],
      payments: [{ id: String(b.payments[0]._id), kind: 'final', amount: 2500, by: 'customer', state: 'confirmed', decided: null, recorded: 2500 }],
      done: { customer: true, worker: true }, completion: 'both', noShow: { reported: false, answer: null }, contestedBy: null, cancelledBy: null, photos: 4,
    });
  });
  test('versions: older agreed ones, an offer that waits, an offer that was replaced', () => {
    const s = makeLedger().offer(0, 'customer').accept(1).agree(2, 'worker').offer(3, 'worker', { amount: 4000, total: 4000 }).offer(4, 'worker', { amount: 3500, total: 3500 }).agree(5, 'customer').offer(6, 'worker', { amount: 6000, total: 6000 });
    const facts = caseFacts(s.b, { photos: [], checkState: 'sealed' });
    expect([facts.agreed.version, facts.agreed.by, facts.agreed.total]).toEqual([3, 'worker', 3500]);
    expect(facts.older.map((x) => [x.version, x.by, x.total])).toEqual([[1, 'customer', 3000]]);
    expect(facts.offers.map((x) => [x.version, x.by, x.total])).toEqual([[2, 'worker', 4000], [4, 'worker', 6000]]);
  });
  test('an automatic completion is not a press; a no-show, a contest, a cancellation; removed photos do not count', () => {
    const s = makeLedger().offer(0, 'customer').accept(1).agree(2, 'worker').workDone(33, 'worker').close(110, { method: 'auto' });
    expect(caseFacts(s.b, { checkState: 'sealed', photos: [{ status: 'removed' }, { status: 'kept' }] })).toMatchObject({ done: { customer: false, worker: true }, completion: 'auto', photos: 1 });
    expect(caseFacts({ ...s.b, dispute: { type: 'completion_contested', openedBy: 'customer', status: 'open' } }, { checkState: 'sealed' })).toMatchObject({ contestedBy: 'customer', photos: 0 });
    expect(caseFacts({ ...s.b, dispute: { type: 'no_show_contested', openedBy: 'worker', status: 'open' }, noShow: { reportedAt: at(5), workerResponse: 'dispute' } }, { checkState: 'waiting' })).toMatchObject({ contestedBy: null, noShow: { reported: true, answer: 'dispute' }, record: 'waiting' });
    expect(caseFacts({ ...s.b, status: 'cancelled', cancelledBy: 'worker' }, { checkState: 'sealed' }).cancelledBy).toBe('worker');
    expect(caseFacts({ ...s.b, status: 'cancelled', cancelledBy: 'system' }, { checkState: 'sealed' }).cancelledBy).toBe(null);
  });
  test('a decided payment has the effective state and amount', () => {
    const s = makeLedger().offer(0, 'customer').accept(1).agree(2, 'worker').payment(5, 1, 'disputed').payment(6, 2, 'disputed').payment(7, 3, 'disputed').payment(8, 4, 'disputed');
    ['received', 'not_received', 'cannot_say'].forEach((result, i) => { s.b.payments[i].decision = { result, amount: null, at: at(50), caseCode: 'DC-2027-000001' }; });
    s.b.payments[3].decision = { result: 'other_amount', amount: 1800, at: at(50), caseCode: 'DC-2027-000001' };
    expect(caseFacts(s.b, { checkState: 'sealed' }).payments.map((p) => [p.state, p.amount, p.decided])).toEqual([['confirmed', 2500, 'received'], ['not_counted', 2500, 'not_received'], ['not_counted', 2500, 'cannot_say'], ['confirmed', 1800, 'other_amount']]);
    expect(caseFacts(s.b, { checkState: 'sealed' }).payments.map((p) => p.recorded)).toEqual([2500, 2500, 2500, 2500]); // what the person wrote down himself
  });
  test('compare.js knows every claim of the list and never uses a clock or a database', () => {
    for (const f of ['facts.js', 'compare.js']) expect(readFileSync(resolve(import.meta.dirname, '../../services/dispute', f), 'utf8'), f).not.toMatch(/new Date\(\)|Date\.now|mongoose|Math\.random/);
    for (const kind of CLAIM_KINDS) expect(['same', 'different', 'no_record']).toContain(ask('customer', claim(kind)).result);
  });
});
