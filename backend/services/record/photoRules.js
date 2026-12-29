// The rules of the photos of the work (Module 8). PURE: the caller loads the booking and its photos.
//
//              before                                              after
//   from       the booking is accepted                             the booking is accepted
//   until      the first "Work done", a no-show report, an open    3 days after completion; not after a no-show report or a
//              dispute, or the end                                 cancellation. Also while a dispute about FINISHED work is open:
//                                                                  the worker must be able to show the work
//
// Module 9: while a case is open, an admin may see the photos, nobody (and no time limit) deletes one, and "after" photos can be added when
// the case is about bad work or damage. The caller puts the open cases into the booking with withOpenCases().
import { PHOTO_STAGES, WORK_RECORD } from '../../config/workRecord.js';

const PEOPLE = ['customer', 'worker'];
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const ms = (value) => (value ? new Date(value).getTime() : null);
const disputeOpen = (b) => b.dispute?.status === 'open';
const underCase = (b) => disputeOpen(b) || (b.openCases ?? []).length > 0;
const PHOTO_CASES = ['quality', 'damage'];
export const withOpenCases = (b, cases) => ({ ...b, openCases: cases.filter((c) => c.status === 'open' && !c.fromDispute).map((c) => c.kind) });
const workDonePressed = (b) => Boolean(b.customerConfirmedAt || b.workerConfirmedAt);
const no = (code) => ({ ok: false, code });

function inWindow(b, stage, now) {
  if (!b.acceptedAt) return false;
  if (stage === 'after' && (b.openCases ?? []).some((kind) => PHOTO_CASES.includes(kind))) return true;
  if (b.noShow?.reportedAt) return false;
  if (stage === 'before') return b.status === 'accepted' && !workDonePressed(b) && !disputeOpen(b);
  if (stage !== 'after') return false;
  if (b.status === 'accepted') return !disputeOpen(b) || b.dispute.type === 'completion_contested';
  return b.status === 'completed' && now.getTime() <= ms(b.completedAt) + WORK_RECORD.AFTER_DAYS * DAY;
}

// The first free place of this person and stage, or null. `slot` is part of a unique index, so two uploads at once never pass the limit.
export function freeSlot(photos, role, stage) {
  const used = new Set(photos.filter((p) => p.status === 'kept' && p.by === role && p.stage === stage).map((p) => p.slot));
  for (let slot = 1; slot <= WORK_RECORD.PHOTOS_PER_STAGE; slot += 1) if (!used.has(slot)) return slot;
  return null;
}

export function canAddPhoto(b, photos, role, stage, now) {
  if (!PEOPLE.includes(role)) return no('FORBIDDEN');
  if (!inWindow(b, stage, now)) return no('WORK_PHOTO_NOT_NOW');
  return freeSlot(photos, role, stage) === null ? no('WORK_PHOTO_LIMIT') : { ok: true };
}

// The person who added it: until the first "Work done", or within one hour after the upload; never while a dispute is open.
export function canDeletePhoto(b, photo, role, now) {
  if (photo.status !== 'kept') return no('WORK_PHOTO_GONE');
  if (photo.by !== role) return no('WORK_PHOTO_NOT_YOURS');
  if (underCase(b)) return no('DISPUTE_OPEN');
  const fresh = now.getTime() <= ms(photo.at) + WORK_RECORD.DELETE_WITHIN_MINUTES * MINUTE;
  return !workDonePressed(b) || fresh ? { ok: true } : no('WORK_PHOTO_DELETE_LATE');
}

export function canReportPhoto(photo, role) {
  if (!PEOPLE.includes(role)) return no('FORBIDDEN');
  if (photo.status !== 'kept') return no('WORK_PHOTO_GONE');
  return photo.report?.status === 'waiting' ? no('WORK_PHOTO_REPORTED') : { ok: true };
}

// viewer: 'customer' or 'worker' = one of the two people of THIS booking (the caller has checked that), or 'admin'
export function canSeePhoto(b, photo, viewer) {
  if (photo.status !== 'kept') return false;
  if (PEOPLE.includes(viewer)) return true;
  return viewer === 'admin' && (underCase(b) || photo.report?.status === 'waiting');
}

export const photoTimeOver = (b, now) => Boolean(b.closedAt) && !underCase(b) && now.getTime() >= ms(b.closedAt) + WORK_RECORD.KEEP_DAYS * DAY;

export const photoActions = (b, photos, role, now) => Object.fromEntries(PHOTO_STAGES.map((stage) => {
  const add = canAddPhoto(b, photos, role, stage, now).ok;
  return [stage, { add, left: add ? WORK_RECORD.PHOTOS_PER_STAGE - photos.filter((p) => p.status === 'kept' && p.by === role && p.stage === stage).length : 0 }];
}));
