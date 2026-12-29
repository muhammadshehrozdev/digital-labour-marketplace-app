// Validation for the Module 8 routes: photos of the work, the receipt check and the admin's record pages (zod, strict: unknown keys -> 400).
import { z } from 'zod';
import { PHOTO_REPORT_REASONS, PHOTO_STAGES, WORK_RECORD } from '../config/workRecord.js';
import { noCnic, objectId } from './common.js';

export const photoUploadSchema = z
  .object({
    stage: z.enum(PHOTO_STAGES, { error: 'WORK_PHOTO_STAGE_INVALID' }),
    consent: z.literal('true', { error: 'CONSENT_REQUIRED' }),
  })
  .strict();
export const photoIdParams = z.object({ id: objectId, photoId: objectId }).strict();
export const photoReportSchema = z.object({ reason: z.enum(PHOTO_REPORT_REASONS, { error: 'WORK_PHOTO_REASON_INVALID' }) }).strict();

export const adminPhotosQuerySchema = z.object({ status: z.enum(['reported'], { error: 'STATUS_UNKNOWN' }).optional() }).strict();
export const adminPhotoIdParams = z.object({ id: objectId }).strict();
export const photoDecisionSchema = z
  .object({
    decision: z.enum(['keep', 'remove'], { error: 'WORK_PHOTO_DECISION_INVALID' }),
    note: noCnic(z.string({ error: 'WRITTEN_REASON_REQUIRED' }).trim().min(5, 'WRITTEN_REASON_REQUIRED').max(WORK_RECORD.REPORT_NOTE_MAX, { message: 'TEXT_TOO_LONG', abort: true })),
  })
  .strict();

// POST /api/records/check: the text of a receipt, or the three codes from the printed page
const RECEIPT = { error: 'RECEIPT_REQUIRED' };
export const receiptCheckSchema = z.union([
  z.object({ receipt: z.string(RECEIPT).max(400, 'TEXT_TOO_LONG') }).strict(),
  z.object({
    booking: z.string(RECEIPT).trim().toUpperCase().regex(/^BK-\d{4}-\d{6,9}$/, 'BOOKING_ID_INVALID'),
    n: z.number(RECEIPT).int('WHOLE_NUMBER').min(1, 'NUMBER_TOO_SMALL').max(999999999, 'NUMBER_TOO_LARGE'),
    code: z.string(RECEIPT).max(60, 'TEXT_TOO_LONG'),
  }).strict(),
], RECEIPT);

// a booking code of the last page; any short text, because a damaged entry may hold anything
export const adminRecordsQuerySchema = z.object({ after: z.string({ error: 'ONE_VALUE' }).max(200, 'TEXT_TOO_LONG').optional() }).strict();

const CHECKPOINT_KEYS = ['at', 'entries', 'format', 'hash', 'keyId', 'seq', 'sig'];
const whole = (v) => Number.isInteger(v) && v >= 0;
const isCheckpoint = (f) => f !== null && typeof f === 'object' && Object.keys(f).sort().join() === CHECKPOINT_KEYS.join() && whole(f.seq) && whole(f.entries)
  && ['at', 'format', 'hash', 'keyId', 'sig'].every((k) => typeof f[k] === 'string' && f[k].length <= 200);
export const checkpointCheckSchema = z.object({ file: z.any().refine(isCheckpoint, { message: 'CHECKPOINT_INVALID' }) }).strict();
