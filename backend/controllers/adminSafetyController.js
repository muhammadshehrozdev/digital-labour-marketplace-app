// Module 10, admin side: the safety reports. Every route is behind protect + requireRole('admin').
import Booking from '../models/Booking.js';
import SafetyReport from '../models/SafetyReport.js';
import { trusted } from '../services/booking/lifecycle.js';
import { answerReport, openReportCount } from '../services/visits/reports.js';
import { reportForAdmin } from '../services/visits/views.js';
import { peopleFor } from './bookingsController.js';

const PAGE_SIZE = 25;
async function withPeople(reports) {
  const bookings = await Booking.find({ _id: trusted({ $in: reports.map((r) => r.booking) }) }).select('customer worker workerUser skillId skillName city area').lean();
  const people = await peopleFor(bookings);
  const byId = new Map(bookings.map((b) => [String(b._id), b]));
  return reports.map((r) => {
    const b = byId.get(String(r.booking));
    const { workerName, workerIdCode, customerName } = b ? people(b) : {};
    return { ...reportForAdmin(r), work: { skillId: b?.skillId ?? null, skillName: b?.skillName ?? '', city: b?.city ?? '', area: b?.area ?? '' }, worker: { name: workerName ?? '', workerIdCode: workerIdCode ?? null }, customer: { name: customerName ?? '' } };
  });
}

// GET /api/admin/safety-reports?status=open|seen|closed|all&page=  — open ones first, then the ones that were seen, the newest first
export const listReports = async (req, res) => {
  const { status = 'all', page = 1 } = req.validated.query;
  const filter = status === 'all' ? {} : { status };
  const [items, [counted], open] = await Promise.all([
    SafetyReport.aggregate([
      { $match: filter }, { $set: { rank: { $indexOfArray: [['open', 'seen', 'closed'], '$status'] } } }, { $sort: { rank: 1, at: -1, _id: -1 } }, { $skip: (page - 1) * PAGE_SIZE }, { $limit: PAGE_SIZE },
    ]),
    SafetyReport.aggregate([{ $match: filter }, { $count: 'n' }]),
    openReportCount(),
  ]);
  res.set('Cache-Control', 'no-store');
  res.json({ reports: await withPeople(items), open, page, limit: PAGE_SIZE, total: counted?.n ?? 0 });
};

// PATCH /api/admin/safety-reports/:rid { status: 'seen' } | { status: 'closed', reply: { code, note? } }
export const updateReport = async (req, res) => {
  const updated = await answerReport({ id: req.validated.params.rid, admin: req.user._id, now: new Date(), ...req.validated.body });
  res.set('Cache-Control', 'no-store');
  res.json({ report: (await withPeople([updated]))[0], open: await openReportCount() });
};
