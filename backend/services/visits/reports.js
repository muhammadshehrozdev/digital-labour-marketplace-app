// "Tell the admin" (Module 10): a safety report of one of the two people of a booking. The other person never learns that it exists: no
// notification, no field. The audit log gets the code and the kind, never the text.
import mongoose from 'mongoose';
import SafetyReport from '../../models/SafetyReport.js';
import { writeAudit } from '../audit.js';
import { nextYearlyCode } from '../codes.js';
import { notify } from '../notifications.js';
import { canReport } from './rules.js';
import { reportKey } from './visitCheck.js';
import { sealVisitStep } from './visitRecord.js';
import { quietly } from './forget.js';
import { must, refuse } from './visits.js';

const trusted = (value) => mongoose.trusted(value);
export const reportsOf = (bookingId, userId = null) => SafetyReport.find({ booking: bookingId, ...(userId ? { user: userId } : {}) }).sort({ at: 1, _id: 1 }).lean();
export const openReportCount = () => SafetyReport.countDocuments({ status: 'open' });

const log = (r, action, actor, role) => quietly('the log entry of a report', { code: r.bookingCode }, () => writeAudit({
  actor, actorRole: role, action, targetType: 'SafetyReport', targetId: r._id, toState: r.status, details: { code: r.code, booking: r.bookingCode, kind: r.kind },
}));

export async function openReport({ b, role, actor, kind, text, now }) {
  const open = await SafetyReport.countDocuments({ booking: b._id, user: actor, status: trusted({ $ne: 'closed' }) });
  must(canReport(b, role, now, open));
  const report = (await SafetyReport.create({
    code: await nextYearlyCode('safetyReportCode', 'SR', now), booking: b._id, bookingCode: b.code, user: actor, role, kind, text, at: now, ...(b.synthetic ? { synthetic: true } : {}),
  })).toObject();
  await sealVisitStep(b, { reports: [report] }, reportKey(report._id), now);
  await log(report, 'safety_report.opened', actor, role);
  return report;
}

// { status: 'seen' } or { status: 'closed', reply }. Seen twice is the same; a closed one is never changed.
export async function answerReport({ id, admin, status, reply = null, now }) {
  const r = await SafetyReport.findById(id).lean();
  if (!r) throw refuse('SAFETY_REPORT_NOT_FOUND');
  if (status === 'seen' && r.status === 'seen') return r;
  const from = status === 'seen' ? ['open'] : ['open', 'seen'];
  const set = status === 'seen' ? { status, seenAt: now, admin } : { status, closedAt: now, seenAt: r.seenAt ?? now, reply, admin };
  const updated = await SafetyReport.findOneAndUpdate({ _id: r._id, status: trusted({ $in: from }) }, { $set: set }, { returnDocument: 'after', runValidators: true }).lean();
  if (!updated) throw refuse('SAFETY_REPORT_CHANGED');
  await log(updated, status === 'seen' ? 'safety_report.seen' : 'safety_report.closed', admin, 'admin');
  if (status === 'closed') await notify(updated.user, 'safety_report_closed', { bookingId: String(updated.booking), bookingCode: updated.bookingCode, reasonCode: updated.reply.code });
  return updated;
}
