// The processed image bytes of one evidence item, of a work photo (Module 8), or the sound of a case recording (Module 9). Separate from Evidence, so list
// queries never load bytes. Reached only through services/evidence/storage.js.
import mongoose from 'mongoose';
import { RECORDING_TYPES } from '../config/disputes.js';

const evidenceFileSchema = new mongoose.Schema(
  {
    data: { type: Buffer, required: true }, // stored by MongoDB as BinData
    contentType: { type: String, required: true, enum: ['image/webp', ...RECORDING_TYPES] }, // proof and work photos are always WebP
    size: { type: Number, required: true },
    use: { type: String, enum: ['work_photo', 'case_recording'] }, // Module 8: a photo of the work; Module 9: a recording of a case; proof photos have no `use` (no default on purpose)
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

// the daily clean-up reads only this index, never the pictures
evidenceFileSchema.index({ use: 1, _id: 1 }, { partialFilterExpression: { use: 'work_photo' } });
evidenceFileSchema.index({ use: 1, createdAt: 1 }, { partialFilterExpression: { use: 'case_recording' } });

export default mongoose.model('EvidenceFile', evidenceFileSchema);
