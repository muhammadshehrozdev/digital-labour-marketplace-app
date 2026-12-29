// Module 9: the sealed record of a case (services/dispute/caseCheck.js, pure). Every problem code comes from a change made by hand.
// And rule 5 of the module: a payment decision leaves the booking's own work record "sealed"; a changed status does not.
import { describe, test, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { GENESIS_HASH, computeHash } from '../../services/auditChain.js';
import { buildEntry } from '../../services/record/entry.js';
import { keyRing, sealKeyFromSeed, signSeal } from '../../services/record/seal.js';
import { CASE_CHANGED_CODES, CASE_INCOMPLETE_CODES, caseEvents, checkCase } from '../../services/dispute/caseCheck.js';
import { makeLedger } from '../helpers/recordLedger.js';

const CODE = 'DC-2027-000001';
const at = (hours) => new Date(Date.UTC(2027, 0, 20, 9) + hours * 3600000);
const LATER = at(500);
const oid = (n) => `64b0000000000000000000${String(n).padStart(2, '0')}`;
const PAYMENT = { id: oid(71), amount: 2500, recordedBy: 'customer' };
const key = sealKeyFromSeed(Buffer.alloc(32, 7).toString('base64'));
const ring = keyRing({ current: key });
const claim = (kind, amount = null) => ({ kind, amount, who: null, words: ['x'], source: 'card' });

// an honest case with every step, sealed step by step
function honest({ decided = true } = {}) {
  const c = {
    _id: oid(80), code: CODE, bookingCode: 'BK-2027-000001', booking: oid(9), customer: oid(1), workerUser: oid(2), kind: 'payment', fromDispute: false, openedBy: 'customer', status: 'open',
    openedAt: at(0), answerDueAt: at(72), closedAt: null, payment: PAYMENT, paymentApplied: null, decision: null, answer: null, questions: [],
    statement: { at: at(0), card: 'paid', stance: null, text: 'میں نے پیسے دیے تھے', claims: [claim('paid', 2500)], found: [claim('paid', 2500)], corrected: null, recording: null },
  };
  const s = { c, entries: [], log: [], seq: 40, booking: { _id: oid(9), payments: [{ _id: oid(71), amount: 2500, status: 'disputed' }] }, files: {} };
  s.seal = (step, hours, { sign = true, log = true } = {}) => {
    const event = caseEvents(c).find((e) => e.key === step);
    const prev = s.entries.at(-1);
    const entry = buildEntry({ booking: CODE, n: (prev?.n ?? 0) + 1, key: event.key, kind: event.kind, eventAt: event.eventAt, sealedAt: at(hours), prev: prev?.entryHash ?? GENESIS_HASH, salt: randomBytes(16).toString('hex'), content: event.content });
    if (log) {
      const line = { seq: (s.seq += 3), actor: null, actorRole: 'system', action: 'case.sealed', targetType: 'DisputeCase', targetId: c._id, fromState: null, toState: null, reason: null, details: { code: CODE, n: entry.n, key: entry.key, entry: entry.entryHash }, createdAt: at(hours), prevHash: 'a'.repeat(64) };
      line.hash = computeHash(line);
      s.log.push(line);
      entry.register = { seq: line.seq, hash: line.hash };
    }
    s.entries.push({ register: null, ...entry, keyId: sign ? key.keyId : null, sig: sign ? signSeal(key, entry.entryHash, entry.register) : null });
    return s;
  };
  s.check = (over = {}) => checkCase({ ...s, keys: ring, now: LATER, ...over });
  s.codes = (over) => s.check(over).problems.map((p) => p.code);
  s.seal('opened', 0);
  const recording = { _id: oid(90), sha256: 'b'.repeat(64), size: 90000, seconds: 12, type: 'audio/webm', at: at(1), status: 'kept', fileId: oid(91) };
  c.statement.recording = recording;
  s.files[recording._id] = recording.sha256;
  s.seal(`recording:${recording._id}`, 1);
  c.answer = { at: at(5), card: 'not_paid', stance: 'disagree', text: 'nahi mile', claims: [claim('not_paid')], found: [], corrected: null, recording: null };
  s.seal('answer', 5);
  c.questions.push({ _id: oid(95), to: 'worker', code: 'how_much', text: '', askedAt: at(6), dueAt: at(78), reply: null });
  s.seal(`question:${oid(95)}`, 6);
  c.questions[0].reply = { at: at(7), text: 'do hazar', recording: null };
  s.seal(`reply:${oid(95)}`, 7);
  if (decided) {
    Object.assign(c, { status: 'decided', closedAt: at(8), decision: { result: 'other_amount', amount: 2000, note: 'Both said it on the phone.', at: at(8), by: oid(99) }, paymentApplied: true });
    s.booking.payments[0].decision = { result: 'other_amount', amount: 2000, at: at(8), caseCode: CODE };
    s.seal('decided', 8);
  }
  return s;
}
const has = (s, code, over) => s.check(over).problems.find((p) => p.code === code);

describe('an honest case is sealed at every moment', () => {
  test('with every step; and before the decision', () => {
    expect(honest().check()).toEqual({ state: 'sealed', problems: [], waiting: [], count: 6 });
    expect(honest({ decided: false }).check()).toMatchObject({ state: 'sealed', count: 5 });
  });
  test('withdrawn', () => {
    const s = honest({ decided: false });
    Object.assign(s.c, { status: 'withdrawn', closedAt: at(9) });
    expect(s.seal('withdrawn', 9).check()).toMatchObject({ state: 'sealed', count: 6 });
  });
  test('a recording that was deleted by the person or by time: the facts stay, the case stays sealed', () => {
    const s = honest();
    Object.assign(s.c.statement.recording, { status: 'deleted', removedAt: at(400), fileId: null });
    expect(s.check({ files: {} }).state).toBe('sealed');
  });
  test('what the admin corrects and what the server found first are not part of the record', () => {
    const s = honest();
    s.c.statement.corrected = [claim('price', 5)];
    s.c.statement.found = [];
    expect(s.check().state).toBe('sealed');
  });
});

describe('changed', () => {
  test.each([
    ['the words of a person', (s) => { s.c.statement.text = 'other words'; }, { code: 'case_differs', key: 'opened', part: 'words' }],
    ['a claim', (s) => { s.c.answer.claims[0].amount = 700; }, { code: 'case_differs', key: 'answer', part: 'claims' }],
    ['who opened it', (s) => { s.c.openedBy = 'worker'; }, { code: 'case_differs', key: 'opened', part: 'step' }],
    ['the last day for an answer', (s) => { s.c.answerDueAt = at(1); }, { code: 'case_differs', key: 'opened', part: 'step' }],
    ['a question', (s) => { s.c.questions[0].text = 'x'; }, { code: 'case_differs', part: 'question' }],
    ['a reply', (s) => { s.c.questions[0].reply.text = 'x'; }, { code: 'case_differs', part: 'reply' }],
    ['the decision', (s) => { s.c.decision.amount = 100; }, { code: 'case_differs', key: 'decided', part: 'decision' }],
    ['the time of a step', (s) => { s.c.closedAt = at(9); }, { code: 'case_differs', key: 'decided', part: 'time' }],
    ['a step that is gone from the case', (s) => { s.c.questions = []; }, { code: 'case_differs', key: `question:${oid(95)}` }],
    ['the content of an entry', (s) => { s.entries[0].content.words.text = 'x'; }, { code: 'part_changed', n: 1, part: 'words' }],
    ['the content and its hash', (s) => { const e = s.entries[0]; Object.assign(e, buildEntry({ ...e, content: { ...e.content, words: { card: null, text: 'x' } } })); }, { code: 'seal_invalid', n: 1 }],
    ['an entry that is gone', (s) => { s.entries.splice(2, 1); }, { code: 'entry_missing', n: 3 }],
    ['the last entry is gone', (s) => { s.entries.pop(); }, { code: 'entry_missing', n: 6 }],
    ['the link between two entries', (s) => { s.entries[1].prev = GENESIS_HASH; }, { code: 'link_broken', n: 2 }],
    ['the log line', (s) => { s.log[0].details.entry = 'c'.repeat(64); }, { code: 'register_differs', n: 1 }],
    ['the log line is gone', (s) => { s.log.shift(); }, { code: 'register_differs', n: 1 }],
    ['the bytes of a recording', (s) => { s.files[oid(90)] = 'd'.repeat(64); }, { code: 'recording_changed' }],
    ['a kept recording without bytes', (s) => { s.files = {}; }, { code: 'recording_missing' }],
    ['the decision on the payment', (s) => { s.booking.payments[0].decision.amount = 2500; }, { code: 'decision_differs' }],
    ['the decision taken off the payment', (s) => { delete s.booking.payments[0].decision; }, { code: 'decision_differs' }],
  ])('%s', (_name, change, problem) => {
    const s = honest();
    change(s);
    expect(s.check().state).toBe('changed');
    expect(s.check().problems).toContainEqual(expect.objectContaining(problem));
    expect(CASE_CHANGED_CODES).toContain(problem.code);
  });
  test('a decision on a payment although the case was never decided', () => {
    const s = honest({ decided: false });
    s.booking.payments[0].decision = { result: 'received', amount: null, at: at(8), caseCode: CODE };
    expect(has(s, 'decision_differs')).toBeTruthy();
  });
  test('an unknown key', () => {
    expect(has(honest(), 'key_unknown', { keys: keyRing({ current: sealKeyFromSeed(randomBytes(32).toString('base64')) }) })).toMatchObject({ n: 1 });
  });
  test('damaged data is an answer, not an error', () => {
    const s = honest();
    s.entries[0].content = null;
    s.entries[1].parts = 7;
    expect(s.check().state).toBe('changed');
  });
});

describe('incomplete and waiting', () => {
  test('a step without an entry, an entry without a signature', () => {
    const s = honest({ decided: false });
    s.c.questions.push({ _id: oid(96), to: 'customer', code: null, text: 'Which day?', askedAt: at(9), dueAt: at(80), reply: null });
    expect(s.check()).toMatchObject({ state: 'incomplete', problems: [{ code: 'step_not_recorded', key: `question:${oid(96)}` }] });
    s.seal(`question:${oid(96)}`, 9, { sign: false, log: false });
    expect(s.check()).toMatchObject({ state: 'incomplete', problems: [{ code: 'not_sealed', n: 6 }] });
  });
  test('in the first minute the same is only "waiting"', () => {
    const s = honest({ decided: false });
    s.c.questions.push({ _id: oid(96), to: 'customer', code: null, text: 'Which day?', askedAt: at(9), dueAt: at(80), reply: null });
    expect(s.check({ now: new Date(at(9).getTime() + 5000) })).toMatchObject({ state: 'waiting', problems: [], waiting: [`question:${oid(96)}`] });
  });
  test('a decided case whose payment was not written yet', () => {
    const s = honest();
    s.c.paymentApplied = false;
    delete s.booking.payments[0].decision;
    expect(s.check()).toMatchObject({ state: 'incomplete', problems: [{ code: 'decision_not_applied' }] });
    for (const code of ['step_not_recorded', 'not_sealed', 'decision_not_applied']) expect(CASE_INCOMPLETE_CODES).toContain(code);
  });
});

describe('rule 5: the work record of the booking', () => {
  test('stays sealed with a decision in its own field; becomes changed when the status is changed', () => {
    const s = makeLedger().offer(0, 'customer').accept(1).agree(2, 'worker').payment(5, 1, 'disputed').workDone(30, 'worker').workDone(31, 'customer').close(31);
    expect(s.check().state).toBe('sealed');
    s.b.payments[0].decision = { result: 'received', amount: null, at: at(8), caseCode: CODE };
    s.b.paymentState = 'part_paid';
    expect(s.check()).toMatchObject({ state: 'sealed', problems: [] });
    s.b.payments[0].status = 'confirmed';
    expect(s.check().state).toBe('changed');
  });
});
