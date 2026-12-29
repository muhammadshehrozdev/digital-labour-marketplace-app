// Module 9: the two models. A case entry is append-only (like the entries of the work record); the unique indexes stop a second open
// case, a second case of a kind and a second first step. Synthetic data, in-memory MongoDB.
import { describe, test, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import Booking from '../../models/Booking.js';
import CaseEntry from '../../models/CaseEntry.js';
import DisputeCase from '../../models/DisputeCase.js';
import { startTestDb, stopTestDb } from '../helpers/testDb.js';

beforeAll(startTestDb, 60000);
afterAll(stopTestDb);

const id = () => new mongoose.Types.ObjectId();
let n = 0;
const doc = (extra = {}) => ({
  code: `DC-2027-${String((n += 1)).padStart(6, '0')}`, booking: id(), bookingCode: 'BK-2027-000001', customer: id(), workerUser: id(), kind: 'quality', key: 'quality', openedBy: 'customer',
  openedAt: new Date(), answerDueAt: new Date(), statement: { at: new Date(), card: 'bad_quality', text: '', claims: [{ kind: 'bad_quality', source: 'card' }], found: [] }, ...extra,
});
const duplicate = (p) => expect(p).rejects.toMatchObject({ code: 11000 });

describe('DisputeCase', () => {
  test('starts open, without an answer, a decision or a payment', async () => {
    const c = (await DisputeCase.create(doc())).toObject();
    expect(c).toMatchObject({ status: 'open', fromDispute: false, answer: null, decision: null, payment: null, paymentApplied: null, closedAt: null, countedAgainst: null, version: 0, questions: [] });
    expect(c.statement).toMatchObject({ stance: null, corrected: null, recording: null });
    expect(c.statement.claims).toEqual([{ kind: 'bad_quality', amount: null, who: null, words: [], source: 'card' }]);
  });
  test('one OPEN new case per booking; an old dispute is never blocked by it', async () => {
    const booking = id();
    await DisputeCase.create(doc({ booking }));
    await duplicate(DisputeCase.create(doc({ booking, kind: 'damage', key: 'damage' })));
    await DisputeCase.create(doc({ booking, kind: 'completion_contested', key: 'completion_contested', fromDispute: true }));
    await DisputeCase.updateOne({ booking, kind: 'quality' }, { $set: { status: 'withdrawn' } });
    await DisputeCase.create(doc({ booking, kind: 'damage', key: 'damage' }));
    await duplicate(DisputeCase.create(doc({ booking, status: 'decided' }))); // each kind once, also after the end
  });
  test('refuses unknown values', async () => {
    for (const bad of [{ kind: 'late' }, { openedBy: 'admin' }, { status: 'new' }, { statement: { ...doc().statement, card: 'late' } }, { statement: { ...doc().statement, text: 'x'.repeat(501) } }]) await expect(DisputeCase.create(doc(bad))).rejects.toMatchObject({ name: 'ValidationError' });
  });
});

describe('CaseEntry', () => {
  const entry = (extra = {}) => ({ booking: 'DC-2027-000777', n: 1, key: 'opened', kind: 'opened', eventAt: new Date(), sealedAt: new Date(), prev: '0'.repeat(64), salt: 'a', content: { a: 1 }, parts: { a: 'x' }, entryHash: 'h', ...extra });
  test('is append-only; the seal is written once', async () => {
    const e = await CaseEntry.create(entry());
    for (const run of [
      () => CaseEntry.updateOne({ _id: e._id }, { $set: { n: 2 } }), () => CaseEntry.updateMany({}, { $set: { n: 2 } }), () => CaseEntry.findOneAndUpdate({ _id: e._id }, { $set: { n: 2 } }),
      () => CaseEntry.deleteOne({ _id: e._id }), () => CaseEntry.deleteMany({}), () => CaseEntry.findOneAndDelete({ _id: e._id }), () => CaseEntry.replaceOne({ _id: e._id }, entry()),
    ]) await expect((async () => run())()).rejects.toThrow('CaseEntry is append-only');
    e.n = 5;
    await expect(e.save()).rejects.toThrow('CaseEntry is append-only');
    expect(await CaseEntry.setSeal(e._id, { register: { seq: 1, hash: 'x' }, keyId: 'k', sig: 's' })).toBe(true);
    expect(await CaseEntry.setSeal(e._id, { register: { seq: 2, hash: 'y' }, keyId: 'k', sig: 't' })).toBe(false);
    await duplicate(CaseEntry.create(entry({ n: 2 })));
    await duplicate(CaseEntry.create(entry({ key: 'answer' })));
  });
});

test('a payment of a booking has no decision by default, and refuses an unknown one', async () => {
  const path = Booking.schema.path('payments').schema;
  expect(path.path('decision').options.default).toBeUndefined();
  const b = new Booking({ payments: [{ kind: 'final', amount: 100, method: 'cash', paidOn: '2027-01-01', recordedBy: 'worker', recordedAt: new Date() }] });
  expect(b.toObject().payments[0].decision).toBeUndefined();
  b.payments[0].decision = { result: 'maybe', at: new Date(), caseCode: 'DC-2027-000001' };
  expect(b.validateSync().errors['payments.0.decision.result']).toBeTruthy();
});
