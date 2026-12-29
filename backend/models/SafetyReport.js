// "Tell the admin" (Module 10): somebody is hurt, the place is dangerous, somebody is threatened. Read by admins only: the other person of the
// booking never learns that a report exists. It is not a rescue service, and the page says so. The text may hold a phone number (an admin may
// need to call); it is never written to the audit log.
import mongoose from 'mongoose';
import { REPORT_KINDS, REPORT_REPLIES, REPORT_STATUSES, VISITS } from '../config/visits.js';

const { Schema } = mongoose;
const reportSchema = new Schema(
  {
    code: { type: String, required: true, maxlength: 20 }, // SR-2027-000001
    booking: { type: Schema.Types.ObjectId, ref: 'Booking', required: true },
    bookingCode: { type: String, required: true, maxlength: 20 },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ['worker', 'customer'], required: true },
    kind: { type: String, enum: REPORT_KINDS, required: true },
    text: { type: String, trim: true, maxlength: VISITS.REPORT_TEXT_MAX, default: '' },
    at: { type: Date, required: true },
    status: { type: String, enum: REPORT_STATUSES, default: 'open' },
    seenAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
    reply: { type: new Schema({ code: { type: String, enum: REPORT_REPLIES, required: true }, note: { type: String, trim: true, maxlength: VISITS.REPLY_NOTE_MAX, default: '' } }, { _id: false }), default: null },
    admin: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    synthetic: { type: Boolean },
  },
  { versionKey: false }
);
reportSchema.index({ code: 1 }, { unique: true });
reportSchema.index({ status: 1, at: -1 });
reportSchema.index({ booking: 1 });

export default mongoose.model('SafetyReport', reportSchema);
