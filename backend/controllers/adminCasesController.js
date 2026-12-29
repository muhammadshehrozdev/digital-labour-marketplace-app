// Module 9, admin side: the queue of the cases and one case with its sheet. A person decides: the page shows both sides, what the
// platform has recorded and what is missing. It never proposes a decision.
import Booking from '../models/Booking.js';
import DisputeCase from '../models/DisputeCase.js';
import WorkPhoto from '../models/WorkPhoto.js';
import { DISPUTES } from '../config/disputes.js';
import { checkCaseById } from '../services/dispute/caseRecord.js';
import { askQuestion, correctClaims, decideCase, earlierDecisions, finishDecision } from '../services/dispute/cases.js';
import { caseFacts } from '../services/dispute/facts.js';
import { caseSheet } from '../services/dispute/sheet.js';
import { caseForAdmin, caseRow } from '../services/dispute/views.js';
import { checkBooking } from '../services/record/record.js';
import { trusted } from '../services/booking/lifecycle.js';
import { httpError } from '../utils/httpError.js';
import { peopleFor } from './bookingsController.js';

const readyAt = (now) => ({ $and: [{ $eq: ['$status', 'open'] }, { $or: ['$fromDispute', { $ne: [{ $ifNull: ['$answer', null] }, null] }, { $lte: ['$answerDueAt', now] }] }] });

// Disputes that were opened before Module 9: they have no case and are decided on the old page.
async function oldWithoutCase() {
  const withCase = await DisputeCase.distinct('booking', { fromDispute: true, status: 'open' });
  return Booking.countDocuments({ 'dispute.status': 'open', _id: trusted({ $nin: withCase }) });
}

// GET /api/admin/cases?status=open|closed|all&kind=&page=  — what can be decided first, then the longest waiting. A decision that did not
// reach the payment record stays among the open ones, at the top, until an admin has finished it.
export const listCases = async (req, res) => {
  const now = new Date();
  const { status = 'open', kind, page = 1 } = req.validated.query;
  const filter = { ...(status === 'open' ? { $or: [{ status: 'open' }, { paymentApplied: false }] } : status === 'closed' ? { status: { $in: ['decided', 'withdrawn'] } } : {}), ...(kind ? { kind } : {}) };
  const limit = DISPUTES.PAGE_SIZE;
  const [items, [total], [open], old] = await Promise.all([
    DisputeCase.aggregate([
      { $match: filter }, { $set: { ready: { $cond: [readyAt(now), 1, 0] }, rank: { $cond: [{ $eq: ['$paymentApplied', false] }, 2, { $cond: [{ $eq: ['$status', 'open'] }, 1, 0] }] } } },
      { $sort: status === 'closed' ? { closedAt: -1, _id: -1 } : { rank: -1, ready: -1, openedAt: 1, _id: 1 } }, { $skip: (page - 1) * limit }, { $limit: limit },
    ]),
    DisputeCase.aggregate([{ $match: filter }, { $count: 'n' }]),
    DisputeCase.aggregate([{ $match: { status: 'open' } }, { $group: { _id: null, open: { $sum: 1 }, ready: { $sum: { $cond: [readyAt(now), 1, 0] } } } }]),
    oldWithoutCase(),
  ]);
  const bookings = new Map((await Booking.find({ _id: trusted({ $in: items.map((c) => c.booking) }) }).select('customer workerUser worker dispute.type dispute.status').lean()).map((b) => [String(b._id), b]));
  const people = await peopleFor([...bookings.values()]);
  res.set('Cache-Control', 'no-store');
  res.json({
    cases: items.map((c) => { const booking = bookings.get(String(c.booking)); return caseRow(c, { booking, people: people(booking), now }); }),
    counts: { open: open?.open ?? 0, ready: open?.ready ?? 0, oldWithoutCase: old }, page, limit, total: total?.n ?? 0,
  });
};

// One case with everything an admin needs. The two checks run now, each time.
async function respond(res, id, now) {
  const checked = await checkCaseById(id, { now });
  if (!checked) throw httpError(404, 'CASE_NOT_FOUND');
  const { c, booking, result } = checked;
  const [people, record, photos, earlier] = await Promise.all([peopleFor([booking]), checkBooking(booking.code, { now }), WorkPhoto.find({ booking: booking._id }).lean(), earlierDecisions(c, now)]);
  const facts = caseFacts(booking, { photos, checkState: record.result.state });
  res.set('Cache-Control', 'no-store');
  res.json({
    case: caseForAdmin(c, { booking, people: people(booking), now }),
    sheet: caseSheet(c, facts),
    record: { state: record.result.state, entries: record.entries.length },
    caseRecord: { state: result.state, entries: result.count, problems: result.problems },
    earlier,
  });
}
const step = (run) => async (req, res) => {
  const now = new Date();
  const { id } = req.validated.params;
  const c = await DisputeCase.findById(id).lean();
  if (!c) throw httpError(404, 'CASE_NOT_FOUND');
  await run({ id, admin: req.user._id, now, ...req.validated.body }, c);
  await respond(res, id, now);
};

export const getCaseForAdmin = step(async () => {}); // GET /api/admin/cases/:id
export const askPerson = step((data) => askQuestion(data)); // POST /api/admin/cases/:id/questions { to, code | text }
export const correct = step((data) => correctClaims(data)); // PATCH /api/admin/cases/:id/claims { by, claims, version }
export const decide = step((data) => decideCase(data)); // PATCH /api/admin/cases/:id/decision { decision, amount?, note, version }
export const applyAgain = step((data, c) => finishDecision(c)); // POST /api/admin/cases/:id/apply: the second write of a decision, if it failed
