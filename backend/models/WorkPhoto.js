// The facts of one photo of the work (Module 8): a "before" or "after" photo of a booking. The bytes are in EvidenceFile (reached only
// through services/evidence/storage.js), so a list never loads them. When a photo is deleted its bytes go and its facts stay:
// status removed or expired, fileId null. Seen only by the two people of the booking; by an admin only while the booking's dispute is
// open or a report about this photo waits (services/record/photoRules.js).
import mongoose from 'mongoose';
import { PHOTO_REMOVE_REASONS, PHOTO_REPORT_REASONS, PHOTO_STAGES, PHOTO_STATUSES, WORK_RECORD } from '../config/workRecord.js';

const reportSchema = new mongoose.Schema(
  {
    by: { type: String, enum: ['customer', 'worker'], required: true },
    reason: { type: String, enum: PHOTO_REPORT_REASONS, required: true },
    at: { type: Date, required: true },
    status: { type: String, enum: ['waiting', 'kept', 'removed'], default: 'waiting' }, // what the admin decided
    decidedAt: { type: Date, default: null },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    note: { type: String, trim: true, maxlength: WORK_RECORD.REPORT_NOTE_MAX, default: '' },
  },
  { _id: false }
);

const workPhotoSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true },
    by: { type: String, enum: ['customer', 'worker'], required: true },
    stage: { type: String, enum: PHOTO_STAGES, required: true },
    slot: { type: Number, min: 1, max: WORK_RECORD.PHOTOS_PER_STAGE, required: true },
    status: { type: String, enum: PHOTO_STATUSES, default: 'kept' },
    at: { type: Date, required: true }, // when it was uploaded
    consentAt: { type: Date, required: true },
    fileId: { type: mongoose.Schema.Types.ObjectId, ref: 'EvidenceFile', default: null },
    contentType: { type: String, default: 'image/webp' },
    sha256: { type: String, required: true }, // of the stored bytes
    width: { type: Number, required: true },
    height: { type: Number, required: true },
    size: { type: Number, required: true },
    removedAt: { type: Date, default: null },
    removedBy: { type: String, enum: ['customer', 'worker', 'admin', 'system', null], default: null },
    removeReason: { type: String, enum: [...PHOTO_REMOVE_REASONS, null], default: null },
    report: { type: reportSchema, default: null }, // the newest report; older ones are in the audit log
    synthetic: { type: Boolean },
  },
  { versionKey: false }
);

const kept = { partialFilterExpression: { status: 'kept' } };
// slot 1 to 3: two uploads at the same moment can never pass the limit; the same picture only once in a booking
workPhotoSchema.index({ booking: 1, by: 1, stage: 1, slot: 1 }, { unique: true, ...kept });
workPhotoSchema.index({ booking: 1, sha256: 1 }, { unique: true, ...kept });
workPhotoSchema.index({ booking: 1, at: 1 });
workPhotoSchema.index({ status: 1, booking: 1 });
workPhotoSchema.index({ 'report.status': 1, 'report.at': 1 });

export default mongoose.model('WorkPhoto', workPhotoSchema);
