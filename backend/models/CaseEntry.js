// One entry of the sealed record of a case (Module 9). The same form as WorkRecordEntry, in a collection of its own, so that the check of
// the work records, the receipts and the checkpoints of Module 8 never see it. `booking` is the CASE code here (DC-2027-000001): the
// functions of services/record/entry.js put a field of that name into the hash. Append-only; setSeal() writes the seal once.
import mongoose from 'mongoose';
import { sealedEntrySchema } from './WorkRecordEntry.js';

export default mongoose.model('CaseEntry', sealedEntrySchema('CaseEntry'));
