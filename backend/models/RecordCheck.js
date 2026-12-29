// The result of one daily check of the work records (Module 8): numbers, booking codes and problem codes, never a name or a price.
// The newest 30 are kept (config/workRecord.js). `next` is where the next run goes on when the time was over.
import mongoose from 'mongoose';

const recordCheckSchema = new mongoose.Schema(
  {
    at: { type: Date, required: true },
    ms: { type: Number, required: true },
    after: { type: String, default: null }, // the booking code after which this run started
    next: { type: String, default: null }, // null = every booking was reached
    checked: { type: Number, required: true },
    states: { type: mongoose.Schema.Types.Mixed, default: () => ({}) }, // { sealed: 10, changed: 0, ... }
    log: { type: mongoose.Schema.Types.Mixed, default: null }, // { ok, count, badSeq, problemCode }
    found: { type: [mongoose.Schema.Types.Mixed], default: [] }, // [{ booking, state, problems: [{ code, n, key, part }] }]
  },
  { versionKey: false, minimize: false }
);
recordCheckSchema.index({ at: -1 });

export default mongoose.model('RecordCheck', recordCheckSchema);
