// Multipart upload for ONE recording of a case, kept in memory like the photos (middleware/upload.js). The real type is checked from the
// bytes afterwards (services/dispute/recordings.js).
import multer from 'multer';
import { DISPUTES } from '../config/disputes.js';
import { httpError } from '../utils/httpError.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: DISPUTES.RECORDING_MAX_BYTES, files: 1, fields: 5, parts: 6 } }).single('recording');

// the general error handler speaks about photos, so the two usual mistakes get their own words here
export const recordingUpload = (req, res, next) => upload(req, res, (err) => {
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return next(httpError(413, 'CASE_RECORDING_TOO_LARGE'));
  if (err instanceof multer.MulterError && ['LIMIT_UNEXPECTED_FILE', 'LIMIT_FILE_COUNT'].includes(err.code)) return next(httpError(400, 'CASE_RECORDING_REQUIRED'));
  return next(err);
});
