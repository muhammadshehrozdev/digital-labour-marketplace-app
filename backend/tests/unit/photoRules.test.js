// Module 8: who may add, delete, report and see a photo of the work, and when (services/record/photoRules.js, pure). Every border.
import { describe, test, expect } from 'vitest';
import { WORK_RECORD } from '../../config/workRecord.js';
import { canAddPhoto, canDeletePhoto, canReportPhoto, canSeePhoto, freeSlot, photoActions, photoTimeOver } from '../../services/record/photoRules.js';

const T0 = Date.UTC(2027, 0, 10, 8);
const at = (minutes) => new Date(T0 + minutes * 60000);
const DAY = 24 * 60;
const accepted = (over = {}) => ({ status: 'accepted', acceptedAt: at(0), customerConfirmedAt: null, workerConfirmedAt: null, completedAt: null, closedAt: null, noShow: {}, dispute: {}, ...over });
const completed = (over = {}) => accepted({ status: 'completed', customerConfirmedAt: at(100), workerConfirmedAt: at(90), completedAt: at(100), closedAt: at(100), ...over });
const photo = (over = {}) => ({ _id: 'p1', by: 'worker', stage: 'before', slot: 1, status: 'kept', at: at(10), report: null, ...over });
const add = (b, stage, { photos = [], role = 'worker', now = at(200) } = {}) => { const r = canAddPhoto(b, photos, role, stage, now); return r.ok ? 'ok' : r.code; };

describe('adding a photo', () => {
  test.each([
    ['requested', accepted({ status: 'requested', acceptedAt: null }), 'WORK_PHOTO_NOT_NOW', 'WORK_PHOTO_NOT_NOW'],
    ['accepted', accepted(), 'ok', 'ok'],
    ['one pressed "Work done"', accepted({ workerConfirmedAt: at(50) }), 'WORK_PHOTO_NOT_NOW', 'ok'],
    ['no-show reported', accepted({ noShow: { reportedAt: at(50) } }), 'WORK_PHOTO_NOT_NOW', 'WORK_PHOTO_NOT_NOW'],
    ['dispute about finished work open', accepted({ workerConfirmedAt: at(50), dispute: { type: 'completion_contested', status: 'open' } }), 'WORK_PHOTO_NOT_NOW', 'ok'],
    ['another dispute open', accepted({ dispute: { type: 'no_show_contested', status: 'open' } }), 'WORK_PHOTO_NOT_NOW', 'WORK_PHOTO_NOT_NOW'],
    ['completed', completed(), 'WORK_PHOTO_NOT_NOW', 'ok'],
    ['cancelled', accepted({ status: 'cancelled', closedAt: at(50) }), 'WORK_PHOTO_NOT_NOW', 'WORK_PHOTO_NOT_NOW'],
    ['declined', accepted({ status: 'declined', acceptedAt: null, closedAt: at(50) }), 'WORK_PHOTO_NOT_NOW', 'WORK_PHOTO_NOT_NOW'],
  ])('%s', (_, b, before, after) => expect([add(b, 'before'), add(b, 'after')]).toEqual([before, after]));

  test('"after" photos until 3 days after the completion, to the minute', () => {
    const end = 100 + WORK_RECORD.AFTER_DAYS * DAY;
    expect(add(completed(), 'after', { now: at(end) })).toBe('ok');
    expect(add(completed(), 'after', { now: at(end + 1) })).toBe('WORK_PHOTO_NOT_NOW');
  });
  test('three per person and stage; a removed photo gives its place back; an admin never adds one', () => {
    const three = [1, 2, 3].map((slot) => photo({ slot }));
    expect(add(accepted(), 'before', { photos: three.slice(0, 2) })).toBe('ok');
    expect(add(accepted(), 'before', { photos: three })).toBe('WORK_PHOTO_LIMIT');
    expect(add(accepted(), 'before', { photos: three, role: 'customer' })).toBe('ok');
    expect(add(accepted(), 'after', { photos: three })).toBe('ok');
    expect(freeSlot([three[0], { ...three[1], status: 'removed' }, three[2]], 'worker', 'before')).toBe(2);
    expect(freeSlot(three, 'worker', 'before')).toBe(null);
    expect(add(accepted(), 'before', { role: 'admin' })).toBe('FORBIDDEN');
    expect(add(accepted(), 'side')).toBe('WORK_PHOTO_NOT_NOW');
  });
});

describe('deleting a photo', () => {
  const del = (b, p, role = 'worker', now = at(300)) => { const r = canDeletePhoto(b, p, role, now); return r.ok ? 'ok' : r.code; };
  test('only by the person who added it, until the first "Work done"', () => {
    expect(del(accepted(), photo())).toBe('ok');
    expect(del(accepted(), photo(), 'customer')).toBe('WORK_PHOTO_NOT_YOURS');
    expect(del(accepted({ customerConfirmedAt: at(20) }), photo())).toBe('WORK_PHOTO_DELETE_LATE');
    expect(del(accepted({ status: 'cancelled', closedAt: at(20) }), photo())).toBe('ok');
  });
  test('or within one hour after the upload, to the minute', () => {
    const b = completed();
    expect(del(b, photo({ stage: 'after', at: at(110) }), 'worker', at(110 + WORK_RECORD.DELETE_WITHIN_MINUTES))).toBe('ok');
    expect(del(b, photo({ stage: 'after', at: at(110) }), 'worker', at(111 + WORK_RECORD.DELETE_WITHIN_MINUTES))).toBe('WORK_PHOTO_DELETE_LATE');
  });
  test('never while a dispute is open; never twice', () => {
    expect(del(accepted({ dispute: { type: 'completion_contested', status: 'open' } }), photo(), 'worker', at(11))).toBe('DISPUTE_OPEN');
    expect(del(accepted(), photo({ status: 'removed' }))).toBe('WORK_PHOTO_GONE');
    expect(del(completed({ dispute: { type: 'completion_contested', status: 'decided' } }), photo({ at: at(299) }))).toBe('ok');
  });
});

describe('reporting and seeing', () => {
  test('either person, at any time, once while the report waits', () => {
    for (const role of ['customer', 'worker']) expect(canReportPhoto(photo(), role)).toEqual({ ok: true });
    expect(canReportPhoto(photo({ report: { by: 'worker', status: 'waiting' } }), 'customer')).toMatchObject({ code: 'WORK_PHOTO_REPORTED' });
    expect(canReportPhoto(photo({ report: { by: 'worker', status: 'kept' } }), 'customer')).toEqual({ ok: true });
    expect(canReportPhoto(photo({ status: 'expired' }), 'customer')).toMatchObject({ code: 'WORK_PHOTO_GONE' });
    expect(canReportPhoto(photo(), 'admin')).toMatchObject({ code: 'FORBIDDEN' });
  });
  test('the two people always; an admin only while a dispute is open or the report about THIS photo waits', () => {
    const waiting = photo({ report: { by: 'customer', status: 'waiting' } });
    for (const role of ['customer', 'worker']) expect(canSeePhoto(completed(), photo(), role)).toBe(true);
    expect(canSeePhoto(completed(), photo(), 'admin')).toBe(false);
    expect(canSeePhoto(completed(), waiting, 'admin')).toBe(true);
    expect(canSeePhoto(accepted({ dispute: { status: 'open' } }), photo(), 'admin')).toBe(true);
    expect(canSeePhoto(completed({ dispute: { status: 'decided' } }), photo({ report: { status: 'kept' } }), 'admin')).toBe(false);
    for (const role of ['customer', 'admin']) expect(canSeePhoto(accepted({ dispute: { status: 'open' } }), photo({ status: 'removed' }), role)).toBe(false);
    expect(canSeePhoto(completed(), photo(), undefined)).toBe(false);
  });
});

test('the time is over 180 days after the booking closed, never while a dispute is open', () => {
  const end = 100 + WORK_RECORD.KEEP_DAYS * DAY;
  expect(photoTimeOver(completed(), at(end - 1))).toBe(false);
  expect(photoTimeOver(completed(), at(end))).toBe(true);
  expect(photoTimeOver(completed({ dispute: { status: 'open' } }), at(end + 5))).toBe(false);
  expect(photoTimeOver(accepted(), at(end * 9))).toBe(false);
});

test('photoActions: what the page offers', () => {
  expect(photoActions(accepted(), [photo(), photo({ slot: 2 })], 'worker', at(20))).toEqual({ before: { add: true, left: 1 }, after: { add: true, left: 3 } });
  expect(photoActions(completed(), [], 'customer', at(120))).toEqual({ before: { add: false, left: 0 }, after: { add: true, left: 3 } });
  expect(photoActions(completed(), [], 'admin', at(120))).toEqual({ before: { add: false, left: 0 }, after: { add: false, left: 0 } });
});
