// Creates in-app notifications. A failed notification never fails the
// action that caused it (the decision is already saved and audited): the error is only logged.
import Notification, { NOTIFICATION_TYPES } from '../models/Notification.js';

// Module 4 adds bookingId, bookingCode, rating and outcome; Module 5 adds amount, unit and paymentId.
// Module 9 adds caseId. Never a phone number or a person's name.
export const ALLOWED_PARAMS = Object.freeze(['skillId', 'skillName', 'evidenceId', 'reasonCode', 'note', 'bookingId', 'bookingCode', 'rating', 'outcome', 'amount', 'unit', 'paymentId', 'caseId']);

// Keeps only known keys and short text, so nothing private can slip into a notification.
export function cleanParams(params = {}) {
  const clean = {};
  for (const key of ALLOWED_PARAMS) {
    const value = params[key];
    if (value === undefined || value === null || value === '') continue;
    clean[key] = String(value).slice(0, 500);
  }
  return clean;
}

export async function notify(userId, type, params) {
  if (!userId || !NOTIFICATION_TYPES.includes(type)) return null;
  try {
    return await Notification.create({ user: userId, type, params: cleanParams(params) });
  } catch (err) {
    console.error(`[notify] could not save a "${type}" notification: ${err.message}`);
    return null;
  }
}

// Evidence review state -> notification type (pending has none: the worker did that).
export const EVIDENCE_NOTIFICATIONS = Object.freeze({
  approved: 'evidence_approved',
  rejected: 'evidence_rejected',
  suspected_fake: 'evidence_suspected_fake',
  revoked: 'evidence_revoked',
});
