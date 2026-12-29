// Module 4: the Work Booking routes. The role check is here; ownership is checked in the controller
// for every booking (a filter on the logged-in user's own id).
import express from 'express';
import { protect, requireRole } from '../middleware/authMiddleware.js';
import { validate } from '../middleware/validate.js';
import {
  createBooking, listMyBookings, getBooking, acceptBooking, declineBooking, cancelBooking, confirmDone, contestDone,
  reportNoShow, respondNoShow, workerDispute,
} from '../controllers/bookingsController.js';
import { createReview } from '../controllers/reviewsController.js';
import { proposeTerms, agreeTerms, recordPayment, confirmPayment, disputePayment } from '../controllers/wageController.js';
import { proposeTermsSchema, agreeTermsSchema, recordPaymentSchema, disputePaymentSchema, paymentIdParams } from '../validators/wage.js';
import { mustOwnBooking, uploadWorkPhoto, getWorkPhotoFile, deleteWorkPhoto, reportWorkPhoto } from '../controllers/workPhotosController.js';
import { getRecord } from '../controllers/recordController.js';
import { photoUploadSchema, photoIdParams, photoReportSchema } from '../validators/workRecord.js';
import { evidenceUpload } from '../middleware/upload.js';
import { createCase } from '../controllers/casesController.js';
import { openCaseSchema } from '../validators/cases.js';
import { arrival, arrivalCode, checkIn, checklist, deleteWorkPlace, finishDay, report, saveWorkPlace } from '../controllers/visitsController.js';
import { arrivalAnswerSchema, checkInSchema, checklistSchema, dayEndSchema, safetyReportSchema, workPlaceSchema } from '../validators/visits.js';
import {
  allowEmptyBody, bookingIdParams, createBookingSchema, myBookingsQuerySchema, declineSchema, cancelSchema, emptySchema,
  contestSchema, noShowRespondSchema, workerDisputeSchema, reviewSchema,
} from '../validators/bookings.js';

const router = express.Router();
const id = validate(bookingIdParams, 'params');
const body = (schema) => [allowEmptyBody, validate(schema)];
const people = requireRole('customer', 'worker');

router.use(protect);
router.post('/', requireRole('customer'), validate(createBookingSchema), createBooking);
router.get('/mine', people, validate(myBookingsQuerySchema, 'query'), listMyBookings);
router.get('/:id', requireRole('customer', 'worker', 'admin'), id, getBooking);
router.post('/:id/accept', requireRole('worker'), id, ...body(emptySchema), acceptBooking);
router.post('/:id/decline', requireRole('worker'), id, ...body(declineSchema), declineBooking);
router.post('/:id/cancel', people, id, ...body(cancelSchema), cancelBooking);
router.post('/:id/confirm-done', people, id, ...body(emptySchema), confirmDone);
router.post('/:id/contest-done', people, id, ...body(contestSchema), contestDone);
router.post('/:id/no-show', requireRole('customer'), id, ...body(emptySchema), reportNoShow);
router.post('/:id/no-show/respond', requireRole('worker'), id, validate(noShowRespondSchema), respondNoShow);
router.post('/:id/dispute', requireRole('worker'), id, validate(workerDisputeSchema), workerDispute);
router.post('/:id/review', requireRole('customer'), id, validate(reviewSchema), createReview);
// Module 5: price terms and payment records (ownership and the other-person rule in the controller)
router.post('/:id/terms', people, id, validate(proposeTermsSchema), proposeTerms);
router.post('/:id/terms/agree', people, id, validate(agreeTermsSchema), agreeTerms);
router.post('/:id/payments', people, id, validate(recordPaymentSchema), recordPayment);
router.post('/:id/payments/:paymentId/confirm', people, validate(paymentIdParams, 'params'), ...body(emptySchema), confirmPayment);
router.post('/:id/payments/:paymentId/dispute', people, validate(paymentIdParams, 'params'), validate(disputePaymentSchema), disputePayment);
// Module 8: the work record, and the photos of the work (the booking is checked before a file is read into memory)
router.get('/:id/record', requireRole('customer', 'worker', 'admin'), id, getRecord);
const photoId = validate(photoIdParams, 'params');
router.post('/:id/photos', people, id, mustOwnBooking, evidenceUpload, validate(photoUploadSchema), uploadWorkPhoto);
router.get('/:id/photos/:photoId/file', requireRole('customer', 'worker', 'admin'), photoId, mustOwnBooking, getWorkPhotoFile);
router.delete('/:id/photos/:photoId', people, photoId, mustOwnBooking, deleteWorkPhoto);
router.post('/:id/photos/:photoId/report', people, photoId, validate(photoReportSchema), mustOwnBooking, reportWorkPhoto);
// Module 9: report a problem with this booking (everything after that is under /api/cases)
router.post('/:id/cases', people, id, validate(openCaseSchema), createCase);
// Module 10: the arrival at the place of work, the end of a day, the safety list, "Tell the admin"
router.post('/:id/check-in', requireRole('worker'), id, validate(checkInSchema), checkIn);
router.post('/:id/day-end', requireRole('worker'), id, validate(dayEndSchema), finishDay);
router.post('/:id/checklist', requireRole('worker'), id, validate(checklistSchema), checklist);
router.post('/:id/arrival', requireRole('customer'), id, validate(arrivalAnswerSchema), arrival);
router.post('/:id/arrival-code', requireRole('customer'), id, ...body(emptySchema), arrivalCode);
router.post('/:id/work-place', requireRole('customer'), id, validate(workPlaceSchema), saveWorkPlace);
router.delete('/:id/work-place', requireRole('customer'), id, ...body(emptySchema), deleteWorkPlace);
router.post('/:id/safety-reports', people, id, validate(safetyReportSchema), report);

export default router;
