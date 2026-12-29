// Validation for the Module 9 routes (zod, strict: unknown keys -> 400). Every text of a person passes the same checks as a dispute note:
// no contact data, no CNIC number. Whether a card, a decision or an amount fits the case is decided by services/dispute/.
import { z } from 'zod';
import { CASE_KINDS, CLAIM_KINDS, CLAIM_WHO, CLAIMS } from '../config/claims.js';
import { CASE_DECISIONS, DISPUTES, READY_QUESTIONS, STANCES } from '../config/disputes.js';
import { SECOND_READER } from '../config/secondReader.js';
import { hasContactInfo } from '../services/booking/contactInfo.js';
import { noCnic, objectId, queryInt } from './common.js';

const words = (max) => noCnic(z.string({ error: 'TEXT_MUST_BE_TEXT' }).trim().max(max, { message: 'TEXT_TOO_LONG', abort: true })).refine((t) => !hasContactInfo(t), { message: 'TEXT_HAS_CONTACT_INFO' });
const amount = z.number({ error: 'CASE_AMOUNT_INVALID' }).int('CASE_AMOUNT_INVALID').min(1, 'CASE_AMOUNT_INVALID').max(DISPUTES.AMOUNT_MAX, 'CASE_AMOUNT_INVALID');

const claim = z
  .object({ kind: z.enum(CLAIM_KINDS, { error: 'CLAIM_INVALID' }), amount: amount.nullable().optional().default(null), who: z.enum(CLAIM_WHO, { error: 'CLAIM_INVALID' }).nullable().optional().default(null) })
  .strict()
  .refine((c) => (c.amount === null || CLAIMS[c.kind].value === 'amount') && (c.who === null || CLAIMS[c.kind].value === 'who'), { message: 'CLAIM_INVALID' });
const claims = z.array(claim, { error: 'CLAIM_INVALID' }).max(CLAIM_KINDS.length, 'CLAIM_INVALID').refine((list) => new Set(list.map((c) => c.kind)).size === list.length, { message: 'CLAIM_INVALID' });

const card = z.enum(CLAIM_KINDS, { error: 'CASE_CARD_INVALID' }).nullable().optional().default(null);
const text = words(DISPUTES.TEXT_MAX).optional().default('');
const voice = z.boolean({ error: 'WRONG_TYPE' }).optional().default(false); // "I answer with my voice": the recording comes right after
const kind = z.enum(CASE_KINDS, { error: 'CASE_KIND_INVALID' });
// the answers to "Did you also say this?", one for each question
const also = z
  .array(z.object({ kind: z.enum(CLAIM_KINDS, { error: 'CLAIM_INVALID' }), yes: z.boolean({ error: 'WRONG_TYPE' }) }).strict(), { error: 'CLAIM_INVALID' })
  .max(SECOND_READER.MAX_QUESTIONS, 'CLAIM_INVALID')
  .refine((list) => new Set(list.map((a) => a.kind)).size === list.length, { message: 'CLAIM_INVALID' })
  .optional()
  .default([]);

export const understandSchema = z.object({ bookingId: objectId, kind, card, text }).strict();
export const openCaseSchema = z
  .object({ kind, paymentId: objectId.nullable().optional().default(null), card, text, claims, also })
  .strict()
  .refine((b) => b.paymentId === null || b.kind === 'payment', { message: 'CASE_KIND_INVALID', path: ['paymentId'] });
export const answerCaseSchema = z.object({ stance: z.enum(STANCES, { error: 'CASE_STANCE_INVALID' }).nullable().optional().default(null), card, text, claims, voice, also }).strict();
export const replySchema = z.object({ text: words(DISPUTES.TEXT_MAX), voice }).strict().refine((r) => r.voice || r.text.length > 0, { message: 'REPLY_EMPTY', path: ['text'] });

export const caseIdParams = z.object({ id: objectId }).strict();
export const questionParams = z.object({ id: objectId, qid: objectId }).strict();
export const recordingParams = z.object({ id: objectId, rid: objectId }).strict();

// multipart: every field is text
export const recordingSchema = z
  .object({
    for: z.string({ error: 'CASE_RECORDING_FOR' }).regex(/^(statement|[0-9a-f]{24})$/, 'CASE_RECORDING_FOR'), // or the id of a question
    seconds: z.string({ error: 'CASE_RECORDING_LENGTH' }).regex(/^\d{1,3}(\.\d{1,3})?$/, 'CASE_RECORDING_LENGTH').transform((s) => Math.round(Number(s))).refine((n) => n <= DISPUTES.RECORDING_SECONDS, { message: 'CASE_RECORDING_LENGTH' }),
    consent: z.literal('true', { error: 'CONSENT_REQUIRED' }),
  })
  .strict();

// ---- admin ----
const version = z.number({ error: 'NUMBER_REQUIRED' }).int('WHOLE_NUMBER').min(0, 'NOT_NEGATIVE');
const person = z.enum(['customer', 'worker'], { error: 'CASE_PERSON_INVALID' });
export const adminCasesQuerySchema = z
  .object({ status: z.enum(['open', 'closed', 'all'], { error: 'STATUS_UNKNOWN' }).optional(), kind: kind.optional(), page: queryInt(1, 1000).optional() })
  .strict();
export const questionSchema = z
  .object({ to: person, code: z.enum(READY_QUESTIONS, { error: 'CASE_QUESTION_INVALID' }).nullable().optional().default(null), text: words(DISPUTES.QUESTION_MAX).optional().default('') })
  .strict()
  .refine((q) => (q.code === null) !== (q.text === ''), { message: 'CASE_QUESTION_INVALID' });
export const correctClaimsSchema = z.object({ by: person, claims, version }).strict();
export const caseDecisionSchema = z
  .object({
    decision: z.enum(CASE_DECISIONS, { error: 'CASE_DECISION_INVALID' }), amount: amount.nullable().optional().default(null), version,
    note: words(DISPUTES.NOTE_MAX).refine((t) => t.length >= DISPUTES.NOTE_MIN, { message: 'WRITTEN_REASON_REQUIRED' }),
  })
  .strict();
