// Module 9: the cases of the two people of a booking (opening one is POST /api/bookings/:id/cases). Ownership is checked for every route.
import express from 'express';
import { protect, requireRole } from '../middleware/authMiddleware.js';
import { recordingUpload } from '../middleware/recordingUpload.js';
import { validate } from '../middleware/validate.js';
import { answer, getCase, getRecordingFile, mustOwnCase, removeRecording, reply, understand, uploadRecording, withdraw } from '../controllers/casesController.js';
import { allowEmptyBody, emptySchema } from '../validators/bookings.js';
import { answerCaseSchema, caseIdParams, questionParams, recordingParams, recordingSchema, replySchema, understandSchema } from '../validators/cases.js';

const router = express.Router();
const people = requireRole('customer', 'worker');
const anyone = requireRole('customer', 'worker', 'admin');
const id = validate(caseIdParams, 'params');
const rid = validate(recordingParams, 'params');

router.use(protect);
router.post('/understand', people, validate(understandSchema), understand);
router.get('/:id', anyone, id, mustOwnCase, getCase);
router.post('/:id/answer', people, id, validate(answerCaseSchema), mustOwnCase, answer);
router.post('/:id/withdraw', people, id, allowEmptyBody, validate(emptySchema), mustOwnCase, withdraw);
router.post('/:id/questions/:qid/reply', people, validate(questionParams, 'params'), validate(replySchema), mustOwnCase, reply);
router.post('/:id/recordings', people, id, mustOwnCase, recordingUpload, validate(recordingSchema), uploadRecording);
router.get('/:id/recordings/:rid/file', anyone, rid, mustOwnCase, getRecordingFile);
router.delete('/:id/recordings/:rid', people, rid, mustOwnCase, removeRecording);

export default router;
