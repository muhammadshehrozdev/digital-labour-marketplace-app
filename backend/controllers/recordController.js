// Module 8: the work record page of one booking, and the public check of a receipt.
import WorkRecordEntry from '../models/WorkRecordEntry.js';
import { httpError } from '../utils/httpError.js';
import { checkReceipt, checkTypedCode, receiptOf } from '../services/record/check.js';
import { normalizeCode, shortCode } from '../services/record/entry.js';
import { sealKeys } from '../services/record/keys.js';
import { withOpenCases } from '../services/record/photoRules.js';
import { checkBooking } from '../services/record/record.js';
import { parseReceipt, receiptState } from '../services/record/seal.js';
import { recordView } from '../services/record/views.js';
import { casesOf } from '../services/dispute/cases.js';
import { loadOwn, roleOf } from './bookingsController.js';

// GET /api/bookings/:id/record  (the two people, admin): everything, with the full check. The receipt is made now and never stored;
// there is none for a changed record, and none for an admin (it belongs to the two people).
export const getRecord = async (req, res) => {
  const now = new Date();
  const viewer = roleOf(req);
  const { code } = await loadOwn(req, now);
  const record = await checkBooking(code, { now });
  if (!record.booking) throw httpError(404, 'BOOKING_NOT_FOUND');
  record.booking = withOpenCases(record.booking, await casesOf(record.booking._id)); // Module 9: an open case changes who may see and delete a photo
  const receipt = viewer === 'admin' ? null : receiptOf(sealKeys().key, record.entries, record.result);
  res.set('Cache-Control', 'no-store');
  res.json({ record: recordView(record, { viewer, now, receipt }) });
};

// POST /api/records/check { receipt } or { booking, n, code }  — public. The answer never holds a name, price, place, photo or reason,
// and it is the same for a wrong code and for a booking that does not exist.
export const checkPublic = async (req, res) => {
  const { receipt, booking, n, code } = req.validated.body;
  const { ring } = sealKeys();
  const load = async (bookingCode) => { const record = await checkBooking(bookingCode); return () => (record.entries.length ? record : null); };
  let answer;
  if (receipt !== undefined) {
    const parsed = parseReceipt(receipt);
    // the signature first: a text that we did not sign never reaches the database
    const find = receiptState(ring, parsed) === 'valid' ? await load(parsed.booking) : () => null;
    answer = checkReceipt(receipt, { keys: ring, find });
  } else {
    // the code first: a wrong code never reaches the booking, so the time of the answer says nothing about it
    const entry = await WorkRecordEntry.findOne({ booking, n }).select('entryHash').lean();
    const fits = /^[0-9a-f]{64}$/.test(entry?.entryHash) && shortCode(entry.entryHash) === normalizeCode(code);
    const find = fits ? await load(booking) : () => null;
    answer = checkTypedCode({ booking, n, code }, { find });
  }
  const { result, kind, eventAt, newer, incomplete } = answer;
  res.set('Cache-Control', 'no-store');
  res.json(result === 'match' ? { result, kind, eventAt, newer, incomplete } : { result });
};
