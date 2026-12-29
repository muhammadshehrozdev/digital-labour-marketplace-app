// Module 8: the photos of the work. The two people of a booking add, see, delete and report them; an admin sees one only while the
// booking's dispute is open or its report waits (every look is written to the audit log), and keeps or removes a reported one.
import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import WorkPhoto from '../models/WorkPhoto.js';
import { httpError } from '../utils/httpError.js';
import { writeAudit } from '../services/audit.js';
import { bookingParams } from '../services/booking/notify.js';
import * as storage from '../services/evidence/storage.js';
import { notify } from '../services/notifications.js';
import { canDeletePhoto, canReportPhoto, canSeePhoto, withOpenCases } from '../services/record/photoRules.js';
import { casesOf } from '../services/dispute/cases.js';
import { addPhoto, mustBeAllowed, removePhoto } from '../services/record/photos.js';
import { loadOwn, otherSide, respond, roleOf } from './bookingsController.js';

const trusted = (value) => mongoose.trusted(value);

// Runs before the file is read: someone else's booking answers 404 and its 4 MB are never taken in.
export const mustOwnBooking = async (req, res, next) => {
  const booking = await loadOwn(req, new Date());
  req.booking = withOpenCases(booking, await casesOf(booking._id)); // Module 9: an open case changes who may see and delete a photo
  next();
};

async function ownPhoto(req) {
  const photo = await WorkPhoto.findOne({ _id: req.validated.params.photoId, booking: req.booking._id }).lean();
  if (!photo) throw httpError(404, 'PHOTO_NOT_FOUND');
  return photo;
}

// POST /api/bookings/:id/photos  (multipart: image, stage, consent)
export const uploadWorkPhoto = async (req, res) => {
  if (!req.file) throw httpError(400, 'PHOTO_REQUIRED');
  const role = roleOf(req);
  const { booking, photo, first } = await addPhoto({ booking: req.booking, role, stage: req.validated.body.stage, buffer: req.file.buffer });
  if (first) await notify(otherSide(booking, role), 'work_photo_added', bookingParams(booking));
  await respond(res, booking, req, photo.at, 201);
};

// GET /api/bookings/:id/photos/:photoId/file
export const getWorkPhotoFile = async (req, res) => {
  const viewer = roleOf(req);
  const photo = await ownPhoto(req);
  if (!canSeePhoto(req.booking, photo, viewer)) throw httpError(404, 'PHOTO_NOT_FOUND');
  const file = await storage.read(photo.fileId);
  if (!file) throw httpError(404, 'PHOTO_NOT_FOUND');
  if (viewer === 'admin') {
    await writeAudit({
      actor: req.user._id, actorRole: 'admin', action: 'workphoto.viewed', targetType: 'Booking', targetId: req.booking._id,
      details: { code: req.booking.code, photo: String(photo._id), why: photo.report?.status === 'waiting' ? 'report' : req.booking.dispute?.status === 'open' ? 'dispute' : 'case' },
    });
  }
  res.set({ 'Content-Type': file.contentType, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline' });
  res.send(file.data);
};

// DELETE /api/bookings/:id/photos/:photoId  (the person who added it)
export const deleteWorkPhoto = async (req, res) => {
  const now = new Date();
  const photo = await ownPhoto(req);
  mustBeAllowed(canDeletePhoto(req.booking, photo, roleOf(req), now));
  if (!(await removePhoto(req.booking, photo, { by: roleOf(req), reason: 'own', now }))) throw httpError(409, 'WORK_PHOTO_GONE');
  await respond(res, req.booking, req, now);
};

// POST /api/bookings/:id/photos/:photoId/report { reason }
export const reportWorkPhoto = async (req, res) => {
  const now = new Date();
  const role = roleOf(req);
  const photo = await ownPhoto(req);
  mustBeAllowed(canReportPhoto(photo, role));
  const { reason } = req.validated.body;
  const saved = await WorkPhoto.updateOne(
    { _id: photo._id, status: 'kept', 'report.status': trusted({ $ne: 'waiting' }) },
    { $set: { report: { by: role, reason, at: now, status: 'waiting', decidedAt: null, decidedBy: null, note: '' } } },
  );
  if (saved.modifiedCount !== 1) throw httpError(409, 'WORK_PHOTO_REPORTED');
  await writeAudit({
    actor: req.user._id, actorRole: role, action: 'workphoto.reported', targetType: 'Booking', targetId: req.booking._id, toState: 'waiting',
    details: { code: req.booking.code, photo: String(photo._id), reasonCode: reason },
  });
  await respond(res, req.booking, req, now);
};

// GET /api/admin/work-photos?status=reported  — the queue, oldest report first
export const listReportedPhotos = async (req, res) => {
  const filter = { status: 'kept', 'report.status': 'waiting' };
  const [photos, total] = await Promise.all([WorkPhoto.find(filter).sort({ 'report.at': 1, _id: 1 }).limit(100).lean(), WorkPhoto.countDocuments(filter)]);
  const bookings = new Map((await Booking.find({ _id: trusted({ $in: photos.map((p) => p.booking) }) }).select('code status').lean()).map((b) => [String(b._id), b]));
  res.set('Cache-Control', 'no-store');
  res.json({
    items: photos.map((p) => {
      const b = bookings.get(String(p.booking));
      return { _id: p._id, booking: { _id: p.booking, code: b?.code ?? null, status: b?.status ?? null }, by: p.by, stage: p.stage, at: p.at, report: { by: p.report.by, reason: p.report.reason, at: p.report.at } };
    }),
    total,
  });
};

// PATCH /api/admin/work-photos/:id { decision: keep | remove, note }  — also while a dispute is open: privacy comes first
export const decidePhotoReport = async (req, res) => {
  const now = new Date();
  const { decision, note } = req.validated.body;
  const photo = await WorkPhoto.findById(req.validated.params.id).lean();
  const booking = photo && (await Booking.findById(photo.booking).lean());
  if (!booking) throw httpError(404, 'PHOTO_NOT_FOUND');
  const decided = { 'report.decidedAt': now, 'report.decidedBy': req.user._id, 'report.note': note };
  const expect = { 'report.status': 'waiting' };
  const saved = decision === 'remove'
    ? await removePhoto(booking, photo, { by: 'admin', reason: photo.report?.reason ?? 'other', now, expect, set: { 'report.status': 'removed', ...decided } })
    : await WorkPhoto.findOneAndUpdate({ _id: photo._id, status: 'kept', ...expect }, { $set: { 'report.status': 'kept', ...decided } }, { returnDocument: 'after' }).lean();
  if (!saved) throw httpError(409, 'WORK_PHOTO_CHANGED');
  await writeAudit({
    actor: req.user._id, actorRole: 'admin', action: decision === 'remove' ? 'workphoto.removed' : 'workphoto.kept', targetType: 'Booking', targetId: booking._id,
    fromState: 'waiting', toState: saved.report.status, reason: note, details: { code: booking.code, photo: String(photo._id), reasonCode: saved.report.reason },
  });
  if (decision === 'remove') await notify(saved.by === 'worker' ? booking.workerUser : booking.customer, 'work_photo_removed', bookingParams(booking, { reasonCode: saved.report.reason, note }));
  res.json({ photo: { _id: saved._id, status: saved.status, report: saved.report.status } });
};
