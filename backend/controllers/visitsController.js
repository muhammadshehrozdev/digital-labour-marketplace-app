// Module 10: the arrivals of a booking, for its two people. Somebody else's booking answers 404 (loadOwn). The rules are in
// services/visits/rules.js, the steps in visits.js, what each person sees in views.js. Every answer is the whole booking again.
import { addPlace, answerArrival, arrive, deletePlace, endDay, makeNewCode, savePlace, sendChecklist } from '../services/visits/visits.js';
import { openReport } from '../services/visits/reports.js';
import { httpError } from '../utils/httpError.js';
import { loadOwn, respond, roleOf } from './bookingsController.js';

const step = (run, status = 200) => async (req, res) => {
  const now = new Date();
  const b = await loadOwn(req, now);
  const done = await run({ b, now, role: roleOf(req), actor: req.user._id, ...req.validated.body });
  if (!done.b) throw httpError(409, 'VISIT_BOOKING_CLOSED'); // it was closed in this moment
  await respond(res, done.b, req, now, status, done.result ? { arrival: done.result } : {});
};

// POST /api/bookings/:id/check-in { clientId, code | noCode, pressedAt?, sentAt?, reading? | readingProblem? }  (the worker)
// The answer also has `arrival`: { day, proof, place, codeDidNotFit }, what this press has become.
// Without code and reason, only with a reading: the place of the phone is added to today's confirmed arrival.
export const checkIn = step((data) => (data.code || data.noCode ? arrive(data) : addPlace(data)));
export const finishDay = step(endDay); // POST /api/bookings/:id/day-end { clientId, pressedAt?, sentAt? }  (the worker)
export const checklist = step(sendChecklist); // POST /api/bookings/:id/checklist { answers }  (the worker)
export const arrival = step(answerArrival); // POST /api/bookings/:id/arrival { here }  (the customer)
export const arrivalCode = step(makeNewCode); // POST /api/bookings/:id/arrival-code  (the customer)
export const saveWorkPlace = step(savePlace); // POST /api/bookings/:id/work-place { reading }  (the customer)
export const deleteWorkPlace = step(deletePlace); // DELETE /api/bookings/:id/work-place  (the customer)
export const report = step(async (data) => { await openReport(data); return { b: data.b }; }, 201); // POST /api/bookings/:id/safety-reports { kind, text }  (both)
