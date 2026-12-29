// Module 9: a case, for the two people of its booking. Somebody else's case answers 404, so nobody learns that it exists.
// The rules are in services/dispute/caseRules.js, the steps in services/dispute/cases.js, what each person sees in views.js.
import Booking from '../models/Booking.js';
import DisputeCase from '../models/DisputeCase.js';
import { alsoAsk } from '../services/dispute/alsoAsk.js';
import { findClaims } from '../services/dispute/claims/find.js';
import { answerCase, mustBeCard, openCase, replyToQuestion, withdrawCase } from '../services/dispute/cases.js';
import { addRecording, deleteRecording, readRecording } from '../services/dispute/recordings.js';
import { caseForAdmin, caseForPerson } from '../services/dispute/views.js';
import { httpError } from '../utils/httpError.js';
import { loadOwn, mineFilter, peopleFor, roleOf } from './bookingsController.js';

const forAdmin = (req) => roleOf(req) === 'admin';

// Runs before a recording is read into memory, like mustOwnBooking.
export const mustOwnCase = async (req, res, next) => {
  const { id } = req.validated.params;
  req.case = await DisputeCase.findOne({ _id: id, ...(forAdmin(req) ? {} : mineFilter(req)) }).lean();
  if (!req.case) throw httpError(404, 'CASE_NOT_FOUND');
  next();
};

async function respond(res, c, req, now, status = 200) {
  const booking = await Booking.findById(c.booking).lean();
  const people = (await peopleFor([booking]))(booking);
  res.set('Cache-Control', 'no-store');
  res.status(status).json({ case: forAdmin(req) ? caseForAdmin(c, { booking, people, now }) : caseForPerson(c, roleOf(req), { booking, people, now }) });
}
const step = (run) => async (req, res) => {
  const now = new Date();
  await respond(res, await run({ c: req.case, role: roleOf(req), actor: req.user._id, now, ...req.validated.body }, req), req, now);
};

// POST /api/cases/understand { bookingId, kind, card, text } — what the page shows before sending. Nothing is stored.
// -> { claims, also? }: also = what the page asks "Did you also say this?" about; it is only there when there is a question.
export const understand = async (req, res) => {
  const { bookingId, kind, card, text } = req.validated.body;
  if (!(await Booking.exists({ _id: bookingId, ...mineFilter(req) }))) throw httpError(404, 'BOOKING_NOT_FOUND');
  mustBeCard(kind, card);
  res.set('Cache-Control', 'no-store');
  const found = findClaims(text, { card });
  const also = alsoAsk(text, { card, found });
  res.json({ claims: found.map(({ kind: k, amount, who, words, source }) => ({ kind: k, amount, who, words, source })), ...(also.length ? { also } : {}) });
};

// POST /api/bookings/:id/cases { kind, paymentId?, card, text?, claims, also? }
export const createCase = async (req, res) => {
  const now = new Date();
  const booking = await loadOwn(req, now);
  const c = await openCase({ booking, role: roleOf(req), actor: req.user._id, now, ...req.validated.body });
  await respond(res, c, req, now, 201);
};

// GET /api/cases/:id  (the two people, admin)
export const getCase = async (req, res) => respond(res, req.case, req, new Date());

export const answer = step((data) => answerCase(data)); // POST /api/cases/:id/answer { stance, card?, text?, claims, also? }
export const withdraw = step((data) => withdrawCase(data)); // POST /api/cases/:id/withdraw
export const reply = step((data, req) => replyToQuestion({ ...data, questionId: req.validated.params.qid })); // POST /api/cases/:id/questions/:qid/reply { text }

// POST /api/cases/:id/recordings  (multipart: recording, for, seconds, consent)
export const uploadRecording = async (req, res) => {
  if (!req.file) throw httpError(400, 'CASE_RECORDING_REQUIRED');
  const { for: target, seconds } = req.validated.body;
  const c = await addRecording({ c: req.case, target, role: roleOf(req), actor: req.user._id, buffer: req.file.buffer, seconds });
  await respond(res, c, req, new Date(), 201);
};

// GET /api/cases/:id/recordings/:rid/file  (the speaker; an admin only while the case is open)
export const getRecordingFile = async (req, res) => {
  const file = await readRecording({ c: req.case, rid: req.validated.params.rid, viewer: roleOf(req), actor: req.user._id });
  if (!file) throw httpError(404, 'CASE_RECORDING_NOT_FOUND');
  res.set({ 'Content-Type': file.contentType, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline' });
  res.send(file.data);
};

// DELETE /api/cases/:id/recordings/:rid  (the speaker, while the case is open)
export const removeRecording = async (req, res) => {
  const now = new Date();
  await respond(res, await deleteRecording({ c: req.case, rid: req.validated.params.rid, role: roleOf(req), actor: req.user._id, now }), req, now);
};
