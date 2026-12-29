// Admin: CSV exports. Admin only. Every download is written to the audit
// log BEFORE the file is sent. A CNIC is never part of an export: the columns below are explicit,
// the CNIC fields are select:false in the model, and services/csv.js also removes any CNIC-like
// number that someone may have typed into a free-text note.
import mongoose from 'mongoose';
import AuditLog from '../models/AuditLog.js';
import WorkerProfile from '../models/WorkerProfile.js';
import Evidence from '../models/Evidence.js';
import User from '../models/User.js';
import Booking from '../models/Booking.js';
import Review from '../models/Review.js';
import { toCsv } from '../services/csv.js';
import { writeAudit } from '../services/audit.js';
import { pktDay } from './adminInsightsController.js';
import { paymentSummary } from '../services/wage/paymentSummary.js';
import { PAYMENT_STATES } from '../config/workTerms.js';

export const EXPORT_MAX_ROWS = 5000;

function dateRange(from, to) {
  if (!from && !to) return null;
  const range = {};
  if (from) range.$gte = new Date(`${from}T00:00:00.000Z`);
  if (to) range.$lt = new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 24 * 60 * 60 * 1000);
  return mongoose.trusted(range);
}

const EXPORTS = {
  // The audit log with its hashes, so the chain can also be checked outside the system.
  audit: {
    async rows({ action, from, to }) {
      const filter = {};
      if (action) filter.action = action;
      const range = dateRange(from, to);
      if (range) filter.createdAt = range;
      return AuditLog.find(filter).sort({ seq: 1 }).limit(EXPORT_MAX_ROWS + 1).populate('actor', 'name -_id').lean();
    },
    columns: [
      { header: 'seq', value: (e) => e.seq },
      { header: 'time_utc', value: (e) => e.createdAt },
      { header: 'actor', value: (e) => e.actor?.name ?? '' },
      { header: 'actor_role', value: (e) => e.actorRole },
      { header: 'action', value: (e) => e.action },
      { header: 'target_type', value: (e) => e.targetType },
      { header: 'target_id', value: (e) => e.targetId },
      { header: 'from_state', value: (e) => e.fromState },
      { header: 'to_state', value: (e) => e.toState },
      { header: 'reason', value: (e) => e.reason },
      { header: 'prev_hash', value: (e) => e.prevHash },
      { header: 'hash', value: (e) => e.hash },
    ],
  },
  // The identity queue: public fields and review dates. No CNIC, phone, email or address.
  identity: {
    async rows({ status = 'Pending' }) {
      const filter = ['Unverified', 'Pending', 'Verified', 'Rejected'].includes(status) ? { verificationStatus: status } : {};
      return WorkerProfile.find(filter)
        .select('workerIdCode occupation category city verificationStatus cnicOnFile identityRequestedAt identityReviewedAt identityNote user updatedAt')
        .populate('user', 'name -_id')
        .sort({ identityRequestedAt: 1, _id: 1 })
        .limit(EXPORT_MAX_ROWS + 1)
        .lean();
    },
    columns: [
      { header: 'worker_id', value: (p) => p.workerIdCode },
      { header: 'name', value: (p) => p.user?.name ?? '' },
      { header: 'occupation', value: (p) => p.occupation },
      { header: 'category', value: (p) => p.category },
      { header: 'city', value: (p) => p.city },
      { header: 'identity_status', value: (p) => p.verificationStatus },
      { header: 'cnic_on_file', value: (p) => (p.cnicOnFile ? 'yes' : 'no') },
      { header: 'requested_at_utc', value: (p) => p.identityRequestedAt },
      { header: 'reviewed_at_utc', value: (p) => p.identityReviewedAt },
      { header: 'note', value: (p) => p.identityNote },
    ],
  },
  // The evidence queue: what was uploaded for which skill and what was decided. No images.
  evidence: {
    async rows({ status = 'pending' }) {
      const filter = ['pending', 'approved', 'rejected', 'suspected_fake', 'revoked'].includes(status) ? { status } : {};
      return Evidence.find(filter)
        .select('skillName type status createdAt reviewedAt reasonCode reviewNote duplicateKind worker profile')
        .populate('worker', 'name -_id')
        .populate('profile', 'workerIdCode -_id')
        .sort({ createdAt: 1, _id: 1 })
        .limit(EXPORT_MAX_ROWS + 1)
        .lean();
    },
    columns: [
      { header: 'evidence_id', value: (e) => String(e._id) },
      { header: 'worker_id', value: (e) => e.profile?.workerIdCode ?? '' },
      { header: 'worker_name', value: (e) => e.worker?.name ?? '' },
      { header: 'skill', value: (e) => e.skillName },
      { header: 'type', value: (e) => e.type },
      { header: 'status', value: (e) => e.status },
      { header: 'uploaded_at_utc', value: (e) => e.createdAt },
      { header: 'reviewed_at_utc', value: (e) => e.reviewedAt },
      { header: 'reason_code', value: (e) => e.reasonCode },
      { header: 'review_note', value: (e) => e.reviewNote },
      { header: 'possible_duplicate', value: (e) => e.duplicateKind ?? '' },
    ],
  },
  // Accounts. Admins may see email and phone (security rules); never the password or its hash.
  users: {
    async rows({ status = 'all' }) {
      const filter = {};
      if (status === 'suspended') filter.status = 'suspended';
      if (status === 'active') filter.status = mongoose.trusted({ $ne: 'suspended' });
      return User.find(filter)
        .select('name email phone role status createdAt suspendedAt suspensionReason')
        .sort({ createdAt: 1, _id: 1 })
        .limit(EXPORT_MAX_ROWS + 1)
        .lean();
    },
    columns: [
      { header: 'name', value: (u) => u.name },
      { header: 'email', value: (u) => u.email },
      { header: 'phone', value: (u) => u.phone },
      { header: 'role', value: (u) => u.role },
      { header: 'status', value: (u) => u.status ?? 'active' },
      { header: 'created_at_utc', value: (u) => u.createdAt },
      { header: 'suspended_at_utc', value: (u) => u.suspendedAt },
      { header: 'suspension_reason', value: (u) => u.suspensionReason },
    ],
  },
  // Module 4: bookings. No phone numbers, no description, no names of customers (codes and states only).
  bookings: {
    auditAction: 'export.bookings',
    async rows({ status = 'all', from, to }) {
      const filter = ['requested', 'accepted', 'completed', 'declined', 'expired', 'cancelled'].includes(status) ? { status } : {};
      const range = dateRange(from, to);
      if (range) filter.createdAt = range;
      return Booking.find(filter)
        .select('code status outcome skillId category city timeSlot scheduledStart createdAt acceptedAt completedAt completionMethod closedAt cancelledBy cancelReason declineReason dispute.type dispute.status dispute.decision worker synthetic')
        .populate('worker', 'workerIdCode -_id')
        .sort({ createdAt: 1, _id: 1 })
        .limit(EXPORT_MAX_ROWS + 1)
        .lean();
    },
    columns: [
      { header: 'booking_code', value: (b) => b.code },
      { header: 'worker_id', value: (b) => b.worker?.workerIdCode ?? '' },
      { header: 'skill', value: (b) => b.skillId },
      { header: 'category', value: (b) => b.category },
      { header: 'city', value: (b) => b.city },
      { header: 'time_slot', value: (b) => b.timeSlot },
      { header: 'scheduled_start_utc', value: (b) => b.scheduledStart },
      { header: 'status', value: (b) => b.status },
      { header: 'outcome', value: (b) => b.outcome },
      { header: 'created_at_utc', value: (b) => b.createdAt },
      { header: 'accepted_at_utc', value: (b) => b.acceptedAt },
      { header: 'completed_at_utc', value: (b) => b.completedAt },
      { header: 'completion_method', value: (b) => b.completionMethod },
      { header: 'closed_at_utc', value: (b) => b.closedAt },
      { header: 'cancelled_by', value: (b) => b.cancelledBy },
      { header: 'cancel_reason', value: (b) => b.cancelReason },
      { header: 'decline_reason', value: (b) => b.declineReason },
      { header: 'dispute_type', value: (b) => b.dispute?.type },
      { header: 'dispute_status', value: (b) => b.dispute?.status },
      { header: 'dispute_decision', value: (b) => b.dispute?.decision },
      { header: 'synthetic', value: (b) => (b.synthetic ? 'yes' : 'no') },
    ],
  },
  // Module 4: reviews. The stars and quick answers only: never the comment or reply text, never names.
  reviews: {
    auditAction: 'export.reviews',
    async rows({ status = 'all', from, to }) {
      const filter = ['visible', 'hidden'].includes(status) ? { status } : {};
      const range = dateRange(from, to);
      if (range) filter.createdAt = range;
      return Review.find(filter)
        .select('booking worker skillId rating onTime workQuality polite priceAsAgreed wouldHireAgain status hidden.reasonCode reports reply.at createdAt synthetic')
        .populate('worker', 'workerIdCode -_id')
        .populate('booking', 'code completionMethod -_id')
        .sort({ createdAt: 1, _id: 1 })
        .limit(EXPORT_MAX_ROWS + 1)
        .lean();
    },
    columns: [
      { header: 'review_id', value: (r) => String(r._id) },
      { header: 'booking_code', value: (r) => r.booking?.code ?? '' },
      { header: 'worker_id', value: (r) => r.worker?.workerIdCode ?? '' },
      { header: 'skill', value: (r) => r.skillId },
      { header: 'stars', value: (r) => r.rating },
      { header: 'on_time', value: (r) => r.onTime },
      { header: 'good_work', value: (r) => r.workQuality },
      { header: 'polite', value: (r) => r.polite },
      { header: 'price_as_agreed', value: (r) => r.priceAsAgreed },
      { header: 'would_hire_again', value: (r) => r.wouldHireAgain },
      { header: 'completion_method', value: (r) => r.booking?.completionMethod ?? '' },
      { header: 'status', value: (r) => r.status },
      { header: 'hidden_reason', value: (r) => r.hidden?.reasonCode },
      { header: 'reports', value: (r) => (r.reports ?? []).length },
      { header: 'has_reply', value: (r) => (r.reply?.at ? 'yes' : 'no') },
      { header: 'created_at_utc', value: (r) => r.createdAt },
      { header: 'synthetic', value: (r) => (r.synthetic ? 'yes' : 'no') },
    ],
  },
  // Module 5: payment records per booking. Codes, amounts, states and dates only: never a name, a phone
  // number, a description or a note (the terms note and the dispute notes are not even loaded).
  payments: {
    auditAction: 'export.payments',
    async rows({ status = 'all', from, to }) {
      const filter = PAYMENT_STATES.includes(status)
        ? { paymentState: status }
        : { $or: [{ paymentState: mongoose.trusted({ $ne: 'no_price' }) }, { 'payments.0': mongoose.trusted({ $exists: true }) }] };
      const range = dateRange(from, to);
      if (range) filter.createdAt = range;
      return Booking.find(filter)
        .select('code skillId category region status createdAt completedAt terms.agreed.unit terms.agreed.total terms.agreed.agreedAt payments.kind payments.amount payments.status payments.paidOn payments.decision paymentState synthetic')
        .sort({ createdAt: 1, _id: 1 })
        .limit(EXPORT_MAX_ROWS + 1)
        .lean();
    },
    columns: [
      { header: 'booking_code', value: (b) => b.code },
      { header: 'skill', value: (b) => b.skillId },
      { header: 'category', value: (b) => b.category },
      { header: 'region', value: (b) => b.region },
      { header: 'booking_status', value: (b) => b.status },
      { header: 'unit', value: (b) => b.terms?.agreed?.unit },
      { header: 'agreed_total', value: (b) => b.terms?.agreed?.total },
      { header: 'confirmed_paid', value: (b) => paymentSummary(b).confirmedPaid },
      { header: 'awaiting', value: (b) => paymentSummary(b).awaiting },
      { header: 'disputed', value: (b) => paymentSummary(b).disputed },
      { header: 'payment_records', value: (b) => (b.payments ?? []).length },
      { header: 'payment_state', value: (b) => paymentSummary(b).state },
      { header: 'created_at_utc', value: (b) => b.createdAt },
      { header: 'agreed_at_utc', value: (b) => b.terms?.agreed?.agreedAt },
      { header: 'completed_at_utc', value: (b) => b.completedAt },
      { header: 'last_paid_on', value: (b) => (b.payments ?? []).map((p) => p.paidOn).sort().pop() ?? '' },
      { header: 'synthetic', value: (b) => (b.synthetic ? 'yes' : 'no') },
    ],
  },
};

// GET /api/admin/exports/:kind?status=&action=&from=&to=
export const downloadExport = async (req, res) => {
  const { kind } = req.validated.params;
  const filters = req.validated.query;
  const definition = EXPORTS[kind];
  const found = await definition.rows(filters);
  const truncated = found.length > EXPORT_MAX_ROWS;
  const rows = truncated ? found.slice(0, EXPORT_MAX_ROWS) : found;

  // No audit entry = no file.
  await writeAudit({
    actor: req.user._id,
    actorRole: 'admin',
    action: definition.auditAction ?? 'export.downloaded',
    targetType: 'Export',
    targetId: kind,
    reason: `Admin downloaded the ${kind} export (${rows.length} rows)`,
    details: { kind, rows: rows.length, truncated, filters },
  });

  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="dlm-${kind}-${pktDay(new Date())}.csv"`,
    'Cache-Control': 'no-store',
    'X-Export-Rows': String(rows.length),
    'X-Export-Truncated': String(truncated),
  });
  res.send(toCsv(definition.columns, rows));
};
