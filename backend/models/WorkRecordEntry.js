// One entry of a work record (Module 8, format "dlm-record-1": services/record/entry.js).
// Append-only, like AuditLog: the hooks refuse every update and delete, with ONE exception, setSeal(): the register and the
// signature are written once, from null. Never here: a phone number, an email, a CNIC, an address line, a budget, a payment note.
import mongoose from 'mongoose';

const registerSchema = new mongoose.Schema({ seq: { type: Number, required: true }, hash: { type: String, required: true } }, { _id: false });

// name: for the message of the hooks. Also used for the entries of a case (Module 9, models/CaseEntry.js).
export function sealedEntrySchema(name) {
  const schema = new mongoose.Schema(
    {
      booking: { type: String, required: true, maxlength: 20 }, // the booking CODE, BK-2027-000001
      n: { type: Number, required: true, min: 1 }, // 1, 2, 3, ... per booking
      key: { type: String, required: true, maxlength: 80 }, // agreement:1, photo_added:<id>, closed, ...
      kind: { type: String, required: true, maxlength: 20 },
      eventAt: { type: Date, required: true },
      sealedAt: { type: Date, required: true },
      prev: { type: String, required: true },
      salt: { type: String, required: true },
      content: { type: mongoose.Schema.Types.Mixed, required: true },
      parts: { type: mongoose.Schema.Types.Mixed, required: true }, // the hash of each part of the content
      entryHash: { type: String, required: true },
      // null until the entry is in the audit log and signed; `sig` stays null for good when there was no key or a crash
      register: { type: registerSchema, default: null },
      keyId: { type: String, default: null },
      sig: { type: String, default: null },
      synthetic: { type: Boolean }, // demo data only (no default on purpose)
    },
    { versionKey: false, minimize: false }
  );

  schema.index({ booking: 1, n: 1 }, { unique: true }); // one chain per booking
  schema.index({ booking: 1, key: 1 }, { unique: true }); // one entry per step
  schema.index({ sig: 1, sealedAt: 1 }); // the entries without a seal, for the admin page

  const refuse = function () {
    throw new Error(`${name} is append-only: updates and deletes are not allowed`);
  };
  for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
    schema.pre(op, refuse);
  }
  schema.pre('save', function () {
    if (!this.isNew) refuse();
  });

  // The only change that exists: register, keyId and sig, once. false = they were already there.
  schema.statics.setSeal = async function setSeal(_id, { register, keyId = null, sig = null }) {
    const result = await this.collection.updateOne({ _id, register: null, sig: null }, { $set: { register, keyId, sig } });
    return result.modifiedCount === 1;
  };
  return schema;
}

export default mongoose.model('WorkRecordEntry', sealedEntrySchema('WorkRecordEntry'));
