// Module 9: who may open, answer, withdraw, ask, reply, record and decide a case, and when (services/dispute/caseRules.js, pure).
import { describe, test, expect } from 'vitest';
import {
  ACTION_CODES, canAnswer, canAsk, canDecide, canOpen, canRecordFor, canReply, canWithdraw, caseKey, countedAgainst, decisionsFor, needsPerson, openActions, withdrawnKey,
} from '../../services/dispute/caseRules.js';
import { DISPUTES } from '../../config/disputes.js';
import { CASE_KINDS, NEW_CASE_KINDS } from '../../config/claims.js';

const NOW = new Date('2027-02-01T10:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const ago = (days, extra = 0) => new Date(NOW.getTime() - days * DAY - extra);
const PID = 'a'.repeat(24);
const booking = (extra = {}) => ({
  _id: 'b'.repeat(24), code: 'BK-2027-000001', status: 'completed', acceptedAt: ago(20), completedAt: ago(5), closedAt: ago(5), dispute: { type: null, status: null },
  terms: { agreed: { version: 1, total: 3000 } }, payments: [], ...extra,
});
const disputed = (extra = {}) => ({ _id: PID, kind: 'final', amount: 3000, status: 'disputed', recordedBy: 'customer', respondedAt: ago(2), decision: null, ...extra });
const open = (kind, b, role, extra = {}) => canOpen(kind, b, role, NOW, extra);
const code = (r) => (r.ok ? 'ok' : r.code);

describe('who may open which case, and until when', () => {
  test('quality: the customer, a completed booking, 14 days', () => {
    expect(code(open('quality', booking(), 'customer'))).toBe('ok');
    expect(code(open('quality', booking(), 'worker'))).toBe('FORBIDDEN');
    expect(code(open('quality', booking({ completedAt: ago(14) }), 'customer'))).toBe('ok');
    expect(open('quality', booking({ completedAt: ago(14, 1) }), 'customer')).toEqual({ ok: false, code: 'CASE_WINDOW_PASSED', params: { days: 14 } });
    expect(code(open('quality', booking({ status: 'accepted', completedAt: null, closedAt: null }), 'customer'))).toBe('CASE_NOT_ALLOWED');
  });
  test('overcharge: the customer; damage and behaviour: both; from the acceptance until 14 days after closing', () => {
    const running = booking({ status: 'accepted', completedAt: null, closedAt: null });
    expect(code(open('overcharge', running, 'customer'))).toBe('ok');
    expect(code(open('overcharge', running, 'worker'))).toBe('FORBIDDEN');
    for (const kind of ['damage', 'behaviour']) for (const role of ['customer', 'worker']) {
      expect(code(open(kind, running, role))).toBe('ok');
      expect(code(open(kind, booking({ closedAt: ago(14) }), role))).toBe('ok');
      expect(code(open(kind, booking({ closedAt: ago(14, 1) }), role))).toBe('CASE_WINDOW_PASSED');
      expect(code(open(kind, booking({ status: 'cancelled', completedAt: null }), role))).toBe('ok'); // cancelled after it was accepted
      expect(code(open(kind, booking({ status: 'requested', acceptedAt: null, completedAt: null, closedAt: null }), role))).toBe('CASE_NOT_ALLOWED');
    }
  });
  test('payment with a record: both; the record is disputed and not decided; the later of 30 days after closing and 14 days after the mark', () => {
    const b = (closed, marked, extra) => booking({ closedAt: closed, payments: [disputed({ respondedAt: marked, ...extra })] });
    const at = (closed, marked, extra) => code(open('payment', b(closed, marked, extra), 'worker', { paymentId: PID }));
    expect(at(ago(30), ago(29))).toBe('ok');
    expect(at(ago(40), ago(14))).toBe('ok'); // marked late
    expect(at(ago(40), ago(14, 1))).toBe('CASE_WINDOW_PASSED');
    expect(at(ago(30, 1), ago(29))).toBe('CASE_WINDOW_PASSED');
    expect(at(null, ago(300))).toBe('ok'); // the booking is still open: no end
    expect(code(open('payment', b(ago(1), ago(1)), 'customer', { paymentId: PID }))).toBe('ok');
    expect(at(ago(1), ago(1), { status: 'confirmed' })).toBe('CASE_NOT_ALLOWED');
    expect(at(ago(1), ago(1), { status: 'awaiting_confirmation', respondedAt: null })).toBe('CASE_NOT_ALLOWED');
    expect(at(ago(1), ago(1), { decision: { result: 'received' } })).toBe('CASE_NOT_ALLOWED');
    expect(code(open('payment', booking(), 'worker', { paymentId: PID }))).toBe('PAYMENT_NOT_FOUND');
  });
  test('payment without a record: the worker, completed, a price agreed, not fully confirmed, 30 days after closing', () => {
    const paid = (amount, extra = {}) => [{ _id: PID, kind: 'final', amount, status: 'confirmed', ...extra }];
    expect(code(open('payment', booking(), 'worker'))).toBe('ok');
    expect(code(open('payment', booking(), 'customer'))).toBe('FORBIDDEN');
    expect(code(open('payment', booking({ payments: paid(2999) }), 'worker'))).toBe('ok');
    expect(code(open('payment', booking({ payments: paid(3000) }), 'worker'))).toBe('CASE_NOT_ALLOWED');
    expect(code(open('payment', booking({ payments: paid(3000, { kind: 'materials' }) }), 'worker'))).toBe('ok'); // materials are not the price
    expect(code(open('payment', booking({ terms: { agreed: null } }), 'worker'))).toBe('CASE_NOT_ALLOWED');
    expect(code(open('payment', booking({ status: 'accepted', completedAt: null, closedAt: null }), 'worker'))).toBe('CASE_NOT_ALLOWED');
    expect(code(open('payment', booking({ closedAt: ago(30) }), 'worker'))).toBe('ok');
    expect(open('payment', booking({ closedAt: ago(30, 1) }), 'worker')).toMatchObject({ code: 'CASE_WINDOW_PASSED', params: { days: 30 } });
  });
  test('one open new case per booking; each kind once; a payment once per record and once without', () => {
    const c = (kind, extra = {}) => ({ kind, key: caseKey(kind, null), status: 'open', fromDispute: false, ...extra });
    expect(code(open('damage', booking(), 'customer', { cases: [c('quality')] }))).toBe('CASE_OPEN_EXISTS');
    expect(code(open('damage', booking(), 'customer', { cases: [c('quality', { status: 'decided' })] }))).toBe('ok');
    expect(code(open('quality', booking(), 'customer', { cases: [c('quality', { status: 'decided' })] }))).toBe('CASE_EXISTS');
    // "We solved it ourselves" closes the subject for the person who said it, never for the other one
    const solved = [c('damage', { status: 'withdrawn', openedBy: 'customer', key: withdrawnKey(caseKey('damage'), 'customer') })];
    expect(code(open('damage', booking(), 'customer', { cases: solved }))).toBe('CASE_EXISTS');
    expect(code(open('damage', booking(), 'worker', { cases: solved }))).toBe('ok');
    const both = [...solved, c('damage', { status: 'withdrawn', openedBy: 'worker', key: withdrawnKey(caseKey('damage'), 'worker') })];
    for (const role of ['customer', 'worker']) expect(code(open('damage', booking(), role, { cases: both }))).toBe('CASE_EXISTS');
    const b = booking({ payments: [disputed()] });
    const withRecord = c('payment', { key: caseKey('payment', PID), status: 'decided' });
    expect(caseKey('payment', PID)).toBe(`payment:${PID}`);
    expect(code(open('payment', b, 'worker', { cases: [withRecord] }))).toBe('ok'); // without a record is another question
    expect(code(open('payment', b, 'worker', { cases: [withRecord], paymentId: PID }))).toBe('CASE_EXISTS');
    // an old dispute that has a case of its own never blocks, but an OPEN old dispute does
    const old = c('completion_contested', { status: 'decided', fromDispute: true });
    expect(code(open('quality', booking(), 'customer', { cases: [old] }))).toBe('ok');
    expect(code(open('quality', booking({ dispute: { type: 'completion_contested', status: 'open' } }), 'customer'))).toBe('DISPUTE_OPEN');
  });
  test('an old kind is never opened here; an unknown role never', () => {
    for (const kind of ['completion_contested', 'no_show_contested', 'cancellation_fault']) expect(code(open(kind, booking(), 'worker'))).toBe('CASE_KIND_INVALID');
    for (const kind of NEW_CASE_KINDS) expect(code(open(kind, booking(), 'admin'))).toBe('FORBIDDEN');
  });
  test('openActions: exactly the kinds this person may open, and the payments that can be decided', () => {
    const b = booking({ payments: [disputed()] });
    expect(openActions(b, 'customer', NOW)).toEqual({ open: ['quality', 'overcharge', 'damage', 'behaviour'], payments: [PID] });
    expect(openActions(b, 'worker', NOW)).toEqual({ open: ['payment', 'damage', 'behaviour'], payments: [PID] });
    expect(openActions(booking({ acceptedAt: null, status: 'declined' }), 'worker', NOW)).toEqual({ open: [], payments: [] });
    expect(openActions(b, 'admin', NOW)).toEqual({ open: [], payments: [] });
  });
});

const kase = (extra = {}) => ({ kind: 'quality', fromDispute: false, openedBy: 'customer', status: 'open', openedAt: ago(1), answerDueAt: new Date(NOW.getTime() + 2 * DAY), statement: { at: ago(1), recording: null }, answer: null, questions: [], payment: null, ...extra });
const q = (id, to, reply = null) => ({ _id: id, to, askedAt: ago(1), reply });

describe('the steps of a case', () => {
  test('answer: the other person, once, also after the three days, not after the end', () => {
    expect(code(canAnswer(kase(), 'worker'))).toBe('ok');
    expect(code(canAnswer(kase(), 'customer'))).toBe('FORBIDDEN');
    expect(code(canAnswer(kase({ answerDueAt: ago(9) }), 'worker'))).toBe('ok');
    expect(code(canAnswer(kase({ answer: { at: ago(0) } }), 'worker'))).toBe('CASE_ANSWERED');
    expect(code(canAnswer(kase({ status: 'decided' }), 'worker'))).toBe('CASE_CLOSED');
    expect(code(canAnswer(kase({ kind: 'completion_contested', fromDispute: true }), 'worker'))).toBe('ok');
  });
  test('withdraw: the opener, new kinds only, before the end', () => {
    expect(code(canWithdraw(kase(), 'customer'))).toBe('ok');
    expect(code(canWithdraw(kase(), 'worker'))).toBe('FORBIDDEN');
    expect(code(canWithdraw(kase({ fromDispute: true }), 'customer'))).toBe('CASE_NOT_ALLOWED');
    expect(code(canWithdraw(kase({ status: 'withdrawn' }), 'customer'))).toBe('CASE_CLOSED');
  });
  test('ask: at most 3 questions per person; reply: only the person asked, once, also late', () => {
    const three = [1, 2, 3].map((i) => q(`q${i}`, 'worker'));
    expect(code(canAsk(kase({ questions: three.slice(1) }), 'worker'))).toBe('ok');
    expect(canAsk(kase({ questions: three }), 'worker')).toEqual({ ok: false, code: 'CASE_QUESTION_LIMIT', params: { max: 3 } });
    expect(code(canAsk(kase({ questions: three }), 'customer'))).toBe('ok');
    expect(code(canAsk(kase({ status: 'decided' }), 'customer'))).toBe('CASE_CLOSED');
    const c = kase({ questions: [q('q1', 'worker'), q('q2', 'worker', { at: ago(0) })] });
    expect(code(canReply(c, 'q1', 'worker'))).toBe('ok');
    expect(code(canReply(c, 'q1', 'customer'))).toBe('CASE_QUESTION_NOT_FOUND'); // it is not said that the question exists
    expect(code(canReply(c, 'q2', 'worker'))).toBe('CASE_QUESTION_ANSWERED');
    expect(code(canReply(c, 'q9', 'worker'))).toBe('CASE_QUESTION_NOT_FOUND');
    expect(code(canReply({ ...c, status: 'decided' }, 'q1', 'worker'))).toBe('CASE_CLOSED');
  });
  test('a recording: the person who has just spoken, one per statement or reply, within 30 minutes', () => {
    const fresh = new Date(NOW.getTime() - DISPUTES.RECORDING_WITHIN_MINUTES * 60000);
    const c = kase({ statement: { at: fresh, recording: null }, answer: { at: new Date(fresh.getTime() - 1), text: 'I did come', recording: null }, questions: [q('q1', 'worker', { at: fresh, text: 'yes', recording: null }), q('q2', 'worker')] });
    expect(code(canRecordFor(c, 'statement', 'customer', NOW))).toBe('ok');
    expect(code(canRecordFor(c, 'statement', 'worker', NOW))).toBe('CASE_RECORDING_NOT_NOW'); // his own statement is one millisecond too old
    expect(code(canRecordFor(c, 'q1', 'worker', NOW))).toBe('ok');
    expect(code(canRecordFor(c, 'q1', 'customer', NOW))).toBe('CASE_QUESTION_NOT_FOUND');
    expect(code(canRecordFor(c, 'q2', 'worker', NOW))).toBe('CASE_RECORDING_NOT_NOW');
    expect(code(canRecordFor({ ...c, statement: { at: fresh, recording: { status: 'deleted' } } }, 'statement', 'customer', NOW))).toBe('CASE_RECORDING_EXISTS');
    expect(code(canRecordFor({ ...c, status: 'decided' }, 'statement', 'customer', NOW))).toBe('CASE_CLOSED');
    expect(code(canRecordFor(kase({ statement: { at: fresh, recording: null } }), 'statement', 'worker', NOW))).toBe('CASE_RECORDING_NOT_NOW'); // no answer yet
  });
  test('decide: after the answer or after the three days; old kinds through the old route', () => {
    expect(canDecide(kase(), NOW)).toEqual({ ok: false, code: 'CASE_WAITING' });
    expect(code(canDecide(kase({ answer: { at: ago(0) } }), NOW))).toBe('ok');
    expect(code(canDecide(kase({ answerDueAt: NOW }), NOW))).toBe('ok');
    expect(code(canDecide(kase({ answerDueAt: new Date(NOW.getTime() + 1) }), NOW))).toBe('CASE_WAITING');
    expect(code(canDecide(kase({ fromDispute: true, answer: { at: ago(0) } }), NOW))).toBe('CASE_USE_DISPUTE');
    expect(code(canDecide(kase({ status: 'withdrawn', answer: { at: ago(0) } }), NOW))).toBe('CASE_CLOSED');
  });
  test('who must act: the other person until he answered, a person with an open question', () => {
    expect([needsPerson(kase(), 'worker'), needsPerson(kase(), 'customer')]).toEqual([true, false]);
    const asked = kase({ answer: { at: ago(0) }, questions: [q('q1', 'customer')] });
    expect([needsPerson(asked, 'worker'), needsPerson(asked, 'customer')]).toEqual([false, true]);
    expect(needsPerson(kase({ status: 'decided' }), 'worker')).toBe(false);
  });
});

describe('the decisions', () => {
  const withRecord = kase({ kind: 'payment', payment: { id: PID, amount: 3000, recordedBy: 'customer' } });
  test('which decisions a case has', () => {
    expect(decisionsFor(withRecord)).toEqual(['received', 'not_received', 'other_amount', 'cannot_say']);
    expect(decisionsFor(kase({ kind: 'payment' }))).toEqual(['still_owed', 'nothing_owed', 'cannot_say']);
    for (const kind of ['quality', 'overcharge', 'damage', 'behaviour']) expect(decisionsFor(kase({ kind }))).toEqual(['right', 'partly_right', 'not_right', 'cannot_say']);
    expect(decisionsFor(kase({ kind: 'no_show_contested', fromDispute: true }))).toEqual(['no_show_confirmed', 'no_show_rejected']);
  });
  test('against whom a decision counts; "not right" never counts against the person who complained', () => {
    expect(['received', 'not_received', 'other_amount', 'cannot_say'].map((d) => countedAgainst(withRecord, d))).toEqual([null, 'customer', null, null]);
    expect(countedAgainst({ ...withRecord, payment: { ...withRecord.payment, recordedBy: 'worker' } }, 'not_received')).toBe('worker');
    expect(['still_owed', 'nothing_owed', 'cannot_say'].map((d) => countedAgainst(kase({ kind: 'payment', openedBy: 'worker' }), d))).toEqual(['customer', null, null]);
    for (const openedBy of ['customer', 'worker']) {
      const other = openedBy === 'customer' ? 'worker' : 'customer';
      expect(['right', 'partly_right', 'not_right', 'cannot_say'].map((d) => countedAgainst(kase({ kind: 'damage', openedBy }), d))).toEqual([other, other, null, null]);
    }
    const old = (kind, d) => countedAgainst(kase({ kind, fromDispute: true, openedBy: 'worker' }), d);
    expect([old('completion_contested', 'not_done_worker_fault'), old('no_show_contested', 'no_show_confirmed'), old('cancellation_fault', 'worker_fault')]).toEqual(['worker', 'worker', 'worker']);
    expect([old('completion_contested', 'work_done'), old('completion_contested', 'not_done_no_fault'), old('no_show_contested', 'no_show_rejected'), old('cancellation_fault', 'no_fault')]).toEqual([null, null, null, null]);
    for (const kind of CASE_KINDS) for (const openedBy of ['customer', 'worker']) for (const d of ['not_right', 'cannot_say', 'nothing_owed']) expect(countedAgainst(kase({ kind, openedBy }), d)).toBe(null);
  });
  test('every refusal has a status (409 for "somebody was faster", 404 for "you may not know")', () => {
    expect(ACTION_CODES).toMatchObject({ CASE_WAITING: 409, CASE_CLOSED: 409, CASE_ANSWERED: 409, CASE_OPEN_EXISTS: 409, CASE_EXISTS: 409, CASE_USE_DISPUTE: 409, CASE_QUESTION_NOT_FOUND: 404, PAYMENT_NOT_FOUND: 404, FORBIDDEN: 403 });
  });
});
