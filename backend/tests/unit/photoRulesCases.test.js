// Module 9: what an open case changes for the photos of the work. Everything else stays as in photoRules.test.js.
import { test, expect } from 'vitest';
import { WORK_RECORD } from '../../config/workRecord.js';
import { canAddPhoto, canDeletePhoto, canSeePhoto, photoActions, photoTimeOver, withOpenCases } from '../../services/record/photoRules.js';

const T0 = Date.UTC(2027, 0, 1);
const at = (days) => new Date(T0 + days * 24 * 3600000);
const completed = { status: 'completed', acceptedAt: at(0), customerConfirmedAt: at(1), workerConfirmedAt: at(1), completedAt: at(1), closedAt: at(1) };
const photo = { _id: 'p', by: 'worker', stage: 'after', slot: 1, status: 'kept', at: at(1), report: null };
const withCase = (kind, over = {}) => withOpenCases(completed, [{ kind, status: 'open', fromDispute: false, ...over }]);

test('withOpenCases: the kinds of the open new cases, without changing the booking', () => {
  expect(withOpenCases(completed, [{ kind: 'quality', status: 'open' }, { kind: 'damage', status: 'decided' }, { kind: 'no_show_contested', status: 'open', fromDispute: true }]).openCases).toEqual(['quality']);
  expect(completed.openCases).toBeUndefined();
});
test('an admin sees the photos while a case is open; nobody deletes one, also not the time', () => {
  for (const kind of ['quality', 'payment', 'behaviour']) {
    expect(canSeePhoto(withCase(kind), photo, 'admin')).toBe(true);
    expect(canDeletePhoto(withCase(kind), photo, 'worker', at(1))).toEqual({ ok: false, code: 'DISPUTE_OPEN' });
    expect(photoTimeOver(withCase(kind), at(WORK_RECORD.KEEP_DAYS + 50))).toBe(false);
  }
  const over = withCase('quality', { status: 'decided' });
  expect(canSeePhoto(over, photo, 'admin')).toBe(false);
  expect(canDeletePhoto(over, photo, 'worker', at(1)).ok).toBe(true);
  expect(photoTimeOver(over, at(WORK_RECORD.KEEP_DAYS + 50))).toBe(true);
});
test('"after" photos can be added while a quality or damage case is open; "before" photos as today', () => {
  const add = (b, stage) => canAddPhoto(b, [], 'customer', stage, at(12)).ok;
  expect([add(completed, 'after'), add(withCase('quality'), 'after'), add(withCase('damage'), 'after')]).toEqual([false, true, true]);
  for (const kind of ['payment', 'overcharge', 'behaviour']) expect(add(withCase(kind), 'after')).toBe(false);
  expect(add(withCase('quality'), 'before')).toBe(false);
  expect(add({ ...withCase('damage'), acceptedAt: null }, 'after')).toBe(false);
  expect(photoActions(withCase('quality'), [], 'worker', at(12)).after).toEqual({ add: true, left: WORK_RECORD.PHOTOS_PER_STAGE });
});
