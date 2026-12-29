// The photos of the work (Module 8): saving, removing, reporting, the time limit and the clean-up. The rules are in photoRules.js.
// Every change is one conditional update, then its entry in the work record (record.js), then the bytes go: a photo that is not
// `kept` is never sent to anybody, so a crash in between can only leave bytes behind, and the daily job removes those.
import mongoose from 'mongoose';
import Booking from '../../models/Booking.js';
import EvidenceFile from '../../models/EvidenceFile.js';
import WorkPhoto from '../../models/WorkPhoto.js';
import DisputeCase from '../../models/DisputeCase.js';
import { WORK_RECORD } from '../../config/workRecord.js';
import { httpError } from '../../utils/httpError.js';
import { detectImageType, processImage, sha256 } from '../evidence/image.js';
import * as storage from '../evidence/storage.js';
import { canAddPhoto, freeSlot, photoTimeOver, withOpenCases } from './photoRules.js';
import { sealStep } from './record.js';

const trusted = (value) => mongoose.trusted(value);
const HOUR = 60 * 60 * 1000;

const readBooking = async (id) => withOpenCases(await Booking.findById(id).lean(), await DisputeCase.find({ booking: id, status: 'open' }).select('kind status fromDispute').lean());
export const photosOf = (booking) => WorkPhoto.find({ booking: booking._id }).sort({ at: 1, _id: 1 }).lean();

// Bytes of all kept work photos together.
export async function photoSpace() {
  const [sum] = await WorkPhoto.aggregate([{ $match: { status: 'kept' } }, { $group: { _id: null, bytes: { $sum: '$size' }, count: { $sum: 1 } } }]);
  return { bytes: sum?.bytes ?? 0, count: sum?.count ?? 0, limit: WORK_RECORD.SPACE_MB * 1024 * 1024 };
}

const STATUS_OF = { FORBIDDEN: 403, WORK_PHOTO_NOT_YOURS: 403, WORK_PHOTO_GONE: 409, WORK_PHOTO_REPORTED: 409 };
export function mustBeAllowed(result) {
  if (!result.ok) throw httpError(STATUS_OF[result.code] ?? 400, result.code, result.code === 'WORK_PHOTO_LIMIT' ? { max: WORK_RECORD.PHOTOS_PER_STAGE } : undefined);
}

// -> { booking, photo, first }. The picture takes a moment to prepare, so the booking is read again and the rules are checked again after it.
export async function addPhoto({ booking, role, stage, buffer }) {
  mustBeAllowed(canAddPhoto(booking, await photosOf(booking), role, stage, new Date()));
  await detectImageType(buffer);
  const image = await processImage(buffer, { maxSide: WORK_RECORD.PHOTO_MAX_SIDE_PX, quality: WORK_RECORD.PHOTO_WEBP_QUALITY });
  const hash = sha256(image.data);
  const { bytes, limit } = await photoSpace();
  if (bytes + image.size > limit) throw httpError(409, 'WORK_PHOTO_SPACE_FULL');

  const fileId = await storage.save(image.data, { contentType: image.contentType, use: 'work_photo' });
  let saved;
  try {
    saved = await saveFacts({ id: booking._id, role, stage, image, hash, fileId });
  } catch (err) {
    await storage.remove(fileId); // no bytes without facts
    throw err;
  }
  // from here on the photo is part of the record: no later error may delete its bytes
  const { current, photo } = saved;
  await sealStep(current, [`photo_added:${photo._id}`], photo.at, { photo });
  let first = false; // only for the notification
  try {
    first = !(await WorkPhoto.exists({ booking: photo.booking, by: role, stage, _id: trusted({ $ne: photo._id }) }));
  } catch (err) {
    console.error(`work photo ${photo._id}: no notification (${err?.name ?? 'Error'})`);
  }
  return { booking: current, photo, first };
}

// Another upload may have taken the last space in the same moment. Then these facts go again (nothing is sealed yet).
async function keepWithinSpace(photo) {
  let over = true;
  try {
    const { bytes, limit } = await photoSpace();
    over = bytes > limit;
  } finally {
    if (over) await WorkPhoto.deleteOne({ _id: photo._id });
  }
  if (over) throw httpError(409, 'WORK_PHOTO_SPACE_FULL');
}

// The free place is part of a unique index: when another upload takes it first, the next free place is tried.
async function saveFacts({ id, role, stage, image, hash, fileId }) {
  for (let attempt = 0; attempt <= WORK_RECORD.PHOTOS_PER_STAGE; attempt += 1) {
    const current = await readBooking(id);
    const photos = await photosOf(current);
    const now = new Date();
    mustBeAllowed(canAddPhoto(current, photos, role, stage, now));
    let photo;
    try {
      photo = await WorkPhoto.create({
        booking: current._id, by: role, stage, slot: freeSlot(photos, role, stage), at: now, consentAt: now, fileId, contentType: image.contentType, sha256: hash, width: image.width,
        height: image.height, size: image.size, ...(current.synthetic ? { synthetic: true } : {}),
      });
    } catch (err) {
      if (err?.code !== 11000) throw err;
      if (await WorkPhoto.exists({ booking: current._id, sha256: hash, status: 'kept' })) throw httpError(409, 'WORK_PHOTO_DUPLICATE');
      continue;
    }
    await keepWithinSpace(photo);
    return { current, photo: photo.toObject() };
  }
  throw httpError(409, 'BOOKING_CHANGED');
}

// Marks a photo as gone (only from `kept`), writes the step into the record, then deletes the bytes. null = somebody else was first.
export async function removePhoto(booking, photo, { by, reason, now, status = 'removed', expect = {}, set = {} }) {
  const gone = await WorkPhoto.findOneAndUpdate(
    { _id: photo._id, status: 'kept', ...expect },
    { $set: { status, removedAt: now, removedBy: by, removeReason: reason, ...set } },
    { returnDocument: 'after' },
  ).lean();
  if (!gone) return null;
  await sealStep(booking, [`photo_${status}:${gone._id}`], now, { photo: gone });
  await deleteBytes(gone);
  return gone;
}
async function deleteBytes(photo) {
  try {
    await storage.remove(photo.fileId);
    await WorkPhoto.updateOne({ _id: photo._id, status: trusted({ $ne: 'kept' }) }, { $set: { fileId: null } });
    return true;
  } catch (err) {
    console.error(`work photo ${photo._id}: the bytes could not be deleted now (${err?.name ?? 'Error'}); the daily job tries again`);
    return false;
  }
}

// ---- the daily job ----
export async function cleanUpPhotos({ now = new Date() } = {}) {
  const expired = await expirePhotos(now);
  let cleaned = 0;
  // photos that are gone but still have their bytes (a crash between the two)
  for (const p of await WorkPhoto.find({ status: trusted({ $ne: 'kept' }), fileId: trusted({ $ne: null }) }).limit(WORK_RECORD.EXPIRE_PER_DAY).lean()) if (await deleteBytes(p)) cleaned += 1;
  // bytes of an upload that never got its facts; one hour old at least, so an upload that runs now is safe. Proof photos have no `use`.
  const old = mongoose.Types.ObjectId.createFromTime(Math.floor((now.getTime() - HOUR) / 1000));
  const files = await EvidenceFile.find({ use: 'work_photo', _id: trusted({ $lt: old }) }).select('_id').lean();
  const known = new Set((await WorkPhoto.find({ fileId: trusted({ $ne: null }) }).select('fileId').lean()).map((p) => String(p.fileId)));
  for (const f of files.filter((x) => !known.has(String(x._id))).slice(0, WORK_RECORD.EXPIRE_PER_DAY)) {
    await storage.remove(f._id);
    cleaned += 1;
  }
  return { expired, cleaned };
}

// Photos whose booking closed long enough ago. This is a step of the server itself, so it gets its entry in the record.
async function expirePhotos(now) {
  const before = new Date(now.getTime() - WORK_RECORD.KEEP_DAYS * 24 * HOUR);
  const due = await WorkPhoto.aggregate([
    { $match: { status: 'kept', booking: { $nin: await DisputeCase.distinct('booking', { status: 'open' }) } } }, // Module 9: not while a case is open
    { $group: { _id: '$booking' } },
    { $lookup: { from: Booking.collection.collectionName, localField: '_id', foreignField: '_id', as: 'b', pipeline: [{ $match: { closedAt: { $ne: null, $lte: before }, 'dispute.status': { $ne: 'open' } } }, { $project: { _id: 1 } }] } },
    { $match: { 'b.0': { $exists: true } } },
    { $limit: WORK_RECORD.EXPIRE_PER_DAY },
  ]);
  let count = 0;
  for (const { _id } of due) {
    const booking = await readBooking(_id);
    if (!photoTimeOver(booking, now)) continue;
    for (const photo of await WorkPhoto.find({ booking: _id, status: 'kept' }).lean()) {
      if (count >= WORK_RECORD.EXPIRE_PER_DAY) return count;
      if (await removePhoto(booking, photo, { by: 'system', reason: 'time_over', now, status: 'expired' })) count += 1;
    }
  }
  return count;
}
