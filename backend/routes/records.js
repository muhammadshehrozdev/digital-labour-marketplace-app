// Module 8: the public check of a receipt (no login: a receipt is also for a family member). Limited per network in app.js.
import express from 'express';
import { validate } from '../middleware/validate.js';
import { checkPublic } from '../controllers/recordController.js';
import { receiptCheckSchema } from '../validators/workRecord.js';

const router = express.Router();
router.post('/check', validate(receiptCheckSchema), checkPublic);

export default router;
