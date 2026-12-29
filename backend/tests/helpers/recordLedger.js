// One booking with everything, sealed step by step in memory (Module 8 unit tests). Synthetic data only.
import { randomBytes } from 'node:crypto';
import { createLedger } from '../../evaluation/sealed-record/ledger.js';
import { checkRecord, indexLog } from '../../services/record/check.js';
import { keyRing, sealKeyFromSeed } from '../../services/record/seal.js';

export const CODE = 'BK-2027-000001';
export const at = (hours) => new Date(Date.UTC(2027, 0, 8, 9) + hours * 3600000);
export const LATER = at(24 * 30);
const oid = (n) => `64b0000000000000000000${String(n).padStart(2, '0')}`;
export const PEOPLE = { customerName: 'Sara K.', workerName: 'Bilal Ahmed', workerIdCode: 'DLM-2026-0001' };

export const terms = (over = {}) => ({
  amount: 3000, unit: 'job', quantity: 1, total: 3000, duration: 'one_day', materials: 'customer_buys', advance: 500, paymentTiming: 'after_work',
  paymentMethod: 'cash', visitCharge: null, extraWork: 'new_price_first', note: '', ...over,
});

export const emptyBooking = (over = {}) => ({
  _id: oid(9), code: CODE, customer: oid(1), workerUser: oid(2), worker: oid(3), skillId: 'elec_wiring', skillName: 'House wiring', category: 'electrical_solar',
  description: 'دو کمروں کی وائرنگ', preferredDate: '2027-01-10', timeSlot: 'morning', city: 'Islamabad', area: 'G-9 Markaz', status: 'requested', outcome: null,
  createdAt: at(0), acceptedAt: null, customerConfirmedAt: null, workerConfirmedAt: null, completedAt: null, completionMethod: null, closedAt: null,
  terms: { status: 'none', version: 0, agreed: null }, termsHistory: [], payments: [], dispute: { type: null, status: null }, ...over,
});

export function makeLedger(over = {}) {
  const key = sealKeyFromSeed(Buffer.alloc(32, 7).toString('base64'));
  const ledger = createLedger({ key, salt: () => randomBytes(16).toString('hex') });
  const b = emptyBooking(over);
  ledger.addBooking(b, { ...PEOPLE });
  const steps = {
    ledger, key, b, ring: keyRing({ current: key }), files: new Map(),
    offer(hours, by, fields = {}, opts) {
      const version = (b.terms.version ?? 0) + 1;
      const t = terms(fields);
      b.terms = { ...t, status: 'proposed', version, proposedBy: by, proposedAt: at(hours), agreed: b.terms.agreed };
      b.termsHistory.push({ version, by, action: 'proposed', at: at(hours), snapshot: { ...t } });
      if (opts !== false) ledger.seal(CODE, `offer:${version}`, at(hours), opts);
      return steps;
    },
    accept(hours) { b.status = 'accepted'; b.acceptedAt = at(hours); return steps; },
    agree(hours, by, opts) {
      const { version } = b.terms;
      const t = Object.fromEntries(Object.keys(terms()).map((k) => [k, b.terms[k]]));
      b.terms = { ...b.terms, status: 'agreed', agreed: { ...t, version, agreedAt: at(hours) } };
      b.termsHistory.push({ version, by, action: 'agreed', at: at(hours), snapshot: { ...t } });
      if (opts !== false) ledger.seal(CODE, `agreement:${version}`, at(hours), opts);
      return steps;
    },
    photo(hours, by, stage, n, opts) {
      const p = { _id: oid(50 + n), booking: b._id, by, stage, slot: 1, status: 'kept', at: at(hours), sha256: String(n).repeat(64).slice(0, 64), width: 800, height: 600, size: 90000, removedAt: null, removedBy: null, removeReason: null };
      ledger.db.photos.get(CODE).push(p);
      steps.files.set(p._id, p.sha256);
      if (opts !== false) ledger.seal(CODE, `photo_added:${p._id}`, at(hours), opts);
      return steps;
    },
    removePhoto(hours, n, by, reason, status = 'removed', opts) {
      const p = ledger.db.photos.get(CODE).find((x) => x._id === oid(50 + n));
      Object.assign(p, { status, removedAt: at(hours), removedBy: by, removeReason: reason });
      steps.files.delete(p._id);
      if (opts !== false) ledger.seal(CODE, `photo_${status}:${p._id}`, at(hours), opts);
      return steps;
    },
    payment(hours, n, status, opts) {
      const p = { _id: oid(70 + n), kind: 'final', amount: 2500, method: 'cash', paidOn: '2027-01-10', recordedBy: 'customer', recordedAt: at(hours - 1), status, respondedAt: at(hours), disputeReason: status === 'disputed' ? 'wrong_amount' : null, disputeNote: 'a private note' };
      b.payments.push(p);
      if (opts !== false) ledger.seal(CODE, `payment:${p._id}:${status}`, at(hours), opts);
      return steps;
    },
    workDone(hours, role, opts) {
      b[role === 'customer' ? 'customerConfirmedAt' : 'workerConfirmedAt'] = at(hours);
      if (opts !== false) ledger.seal(CODE, `work_done:${role}`, at(hours), opts);
      return steps;
    },
    close(hours, { status = 'completed', outcome = 'completed', method = 'both' } = {}, opts) {
      Object.assign(b, { status, outcome, closedAt: at(hours), completionMethod: method, completedAt: status === 'completed' ? at(hours) : null });
      if (opts !== false) ledger.seal(CODE, 'closed', at(hours), opts);
      return steps;
    },
    decide(hours, { type, decision, status, outcome }, opts) {
      Object.assign(b, { status, outcome, dispute: { type, status: 'decided', decision, decidedAt: at(hours) } });
      if (opts !== false) ledger.seal(CODE, 'dispute_decided', at(hours), opts);
      return steps;
    },
    input: (over2 = {}) => {
      const { db } = ledger;
      return {
        code: CODE, booking: db.bookings.get(CODE) ?? null, people: db.people.get(CODE), entries: db.entries.get(CODE) ?? [],
        photos: (db.photos.get(CODE) ?? []).map((p) => ({ ...p, fileHash: steps.files.get(p._id) ?? null })),
        log: indexLog(db.log), start: db.start, keys: steps.ring, now: LATER, ...over2,
      };
    },
    check: (over2 = {}) => checkRecord(steps.input(over2)),
    codes: (over2 = {}) => checkRecord(steps.input(over2)).problems.map((p) => p.code),
  };
  return steps;
}

// offer, agreement, four photos, one payment, both "Work done", completed
export const fullBooking = () => makeLedger()
  .offer(0, 'customer').accept(1).agree(2, 'worker').photo(24, 'worker', 'before', 1).photo(25, 'customer', 'before', 2)
  .photo(30, 'worker', 'after', 3).photo(31, 'customer', 'after', 4).payment(32, 1, 'confirmed').workDone(33, 'worker').workDone(34, 'customer').close(34);
