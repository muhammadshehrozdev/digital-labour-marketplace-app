// One entry of the sealed record of the arrivals of a booking (Module 10). The same form as WorkRecordEntry, in a collection of its own, so
// that the check of the work records, the receipts and the checkpoints of Module 8 never see it. `booking` is the booking code. Append-only.
// Never here: the code of the customer, a coordinate.
import mongoose from 'mongoose';
import { sealedEntrySchema } from './WorkRecordEntry.js';

export default mongoose.model('VisitEntry', sealedEntrySchema('VisitEntry'));
