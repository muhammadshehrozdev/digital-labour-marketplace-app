// Validation for the Module 10 routes (zod, strict: unknown keys -> 400, so a page that sends `proof`, `near` or a day is refused).
// PRIVACY: a refusal names the field, never its value; a place therefore never appears in an answer or in a log line.
import { z } from 'zod';
import { NO_CODE_REASONS, READING_PROBLEMS, REPORT_KINDS, REPORT_REPLIES, REPORT_STATUSES, VISITS } from '../config/visits.js';
import { SAFETY_ITEM_IDS } from '../config/safety.js';
import { toWesternDigits } from '../services/skillExtractor/normalize.js';
import { noCnic, objectId, queryInt } from './common.js';

const clientId = z.string({ error: 'INVALID_FORMAT' }).regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'INVALID_FORMAT').transform((s) => s.toLowerCase());
const moment = z.iso.datetime({ offset: true, error: 'PRESS_TIME_INVALID' }).optional();
const times = { pressedAt: moment, sentAt: moment }; // both, or none
const bothTimes = [(b) => Boolean(b.pressedAt) === Boolean(b.sentAt), { message: 'PRESS_TIME_INVALID', path: ['pressedAt'] }];

const number = (min, max) => z.number({ error: 'PLACE_INVALID' }).min(min, 'PLACE_INVALID').max(max, 'PLACE_INVALID');
const reading = z.object({ lat: number(-90, 90), lon: number(-180, 180), radius: number(0, 1e8) }, { error: 'PLACE_INVALID' }).strict();
// four digits, also typed on an Urdu or Arabic keyboard
const code = z.string({ error: 'CODE_INVALID' }).max(20, { message: 'CODE_INVALID', abort: true }).transform((s) => toWesternDigits(s).replace(/\s/g, '')).pipe(z.string().regex(/^\d{4}$/, 'CODE_INVALID'));

export const checkInSchema = z
  .object({ clientId, code: code.optional(), noCode: z.enum(NO_CODE_REASONS, { error: 'NO_CODE_INVALID' }).optional(), ...times, reading: reading.optional(), readingProblem: z.enum(READING_PROBLEMS, { error: 'NOT_ALLOWED' }).optional() })
  .strict()
  .refine(...bothTimes)
  .refine((b) => !(b.code && b.noCode), { message: 'NO_CODE_INVALID', path: ['noCode'] })
  .refine((b) => !(b.reading && b.readingProblem), { message: 'PLACE_INVALID', path: ['readingProblem'] })
  .refine((b) => b.code || b.noCode || b.reading, { message: 'ARRIVE_EMPTY', path: ['code'] });
export const dayEndSchema = z.object({ clientId, ...times }).strict().refine(...bothTimes);
export const checklistSchema = z
  .object({
    answers: z.array(z.object({ item: z.enum(SAFETY_ITEM_IDS, { error: 'CHECKLIST_INVALID' }), answer: z.enum(['done', 'not_possible'], { error: 'CHECKLIST_INVALID' }) }).strict(), { error: 'CHECKLIST_INVALID' })
      .min(1, 'CHECKLIST_INVALID').max(SAFETY_ITEM_IDS.length, 'CHECKLIST_INVALID')
      .refine((list) => new Set(list.map((a) => a.item)).size === list.length, { message: 'CHECKLIST_INVALID' }),
  })
  .strict();
export const arrivalAnswerSchema = z.object({ here: z.boolean({ error: 'WRONG_TYPE' }) }).strict();
export const workPlaceSchema = z.object({ reading }).strict();

// Only admins read these words, so a phone number is allowed; a CNIC number never is.
const words = (max) => noCnic(z.string({ error: 'TEXT_MUST_BE_TEXT' }).trim().max(max, { message: 'TEXT_TOO_LONG', abort: true })).optional().default('');
export const safetyReportSchema = z.object({ kind: z.enum(REPORT_KINDS, { error: 'SAFETY_KIND_INVALID' }), text: words(VISITS.REPORT_TEXT_MAX) }).strict();

export const adminReportsQuerySchema = z.object({ status: z.enum(['all', ...REPORT_STATUSES], { error: 'STATUS_UNKNOWN' }).optional(), page: queryInt(1, 1000).optional() }).strict();
export const reportIdParams = z.object({ rid: objectId }).strict();
export const reportAnswerSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('seen') }).strict(),
  z.object({ status: z.literal('closed'), reply: z.object({ code: z.enum(REPORT_REPLIES, { error: 'SAFETY_REPLY_INVALID' }), note: words(VISITS.REPLY_NOTE_MAX) }, { error: 'SAFETY_REPLY_INVALID' }).strict() }).strict(),
], { error: 'STATUS_UNKNOWN' });
