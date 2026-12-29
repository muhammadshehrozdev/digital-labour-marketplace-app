// GET /api/cron/daily — the daily tidy-up (Module 4).
// Vercel calls it once a day (backend/vercel.json "crons", 21:00 UTC = 02:00 in Pakistan) and, when the
// project has a CRON_SECRET variable, sends it as "Authorization: Bearer <CRON_SECRET>". Delivery is
// best effort (a run can be missed or arrive twice), so every step is idempotent and correctness never
// depends on this endpoint: the per-request sweep keeps every booking right. This only tidies up.
// It is a GET because the CSRF check (middleware/csrf.js) blocks other methods without a browser Origin.
import { createHash, timingSafeEqual } from 'node:crypto';
import Booking from '../models/Booking.js';
import { getEnv } from '../config/env.js';
import { errorBody } from '../utils/httpError.js';
import { sweepBookings } from '../services/booking/sweep.js';
import { safeRecompute } from '../services/reputation/recompute.js';
import { cleanUpPhotos, runRecordCheck } from '../services/record/daily.js';
import { cleanUpRecordings } from '../services/dispute/recordings.js';
import { deleteOldPlaces } from '../services/visits/forget.js';

// Constant-time comparison (both sides hashed first, so the lengths are always equal).
export function secretMatches(header, secret) {
  if (!secret || typeof header !== 'string') return false;
  const want = createHash('sha256').update(`Bearer ${secret}`).digest();
  const got = createHash('sha256').update(header).digest();
  return timingSafeEqual(want, got);
}

export const requireCronSecret = (req, res, next) => {
  if (!secretMatches(req.headers.authorization, getEnv().CRON_SECRET)) return res.status(401).json(errorBody('CRON_UNAUTHORIZED'));
  return next();
};

export const runDaily = async (req, res) => {
  const now = new Date();
  const swept = await sweepBookings({ now });
  // recency changes slowly, so once a day every worker with any booking gets a fresh snapshot
  const workers = await Booking.distinct('worker');
  let refreshed = 0;
  for (const worker of workers) if (await safeRecompute(worker, now)) refreshed += 1;
  // Module 8: photos whose time is over, then the check of the work records (it reads only; nothing is ever repaired)
  const photos = await quietly('photo clean-up', () => cleanUpPhotos({ now }));
  const recordings = await quietly('recording clean-up', () => cleanUpRecordings({ now })); // Module 9: 180 days after the case was closed
  const places = await quietly('deleting of saved places', () => deleteOldPlaces({ now })); // Module 10
  const records = await quietly('record check', () => runRecordCheck({ now }));
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, at: now, swept, refreshed, photos, recordings, places, records });
};
// A problem in one of the steps of Modules 8 to 10 must not stop the daily job: it answers null for that step.
async function quietly(what, run) {
  try {
    return await run();
  } catch (err) {
    console.error(`daily job: the ${what} failed (${err?.name ?? 'Error'})`);
    return null;
  }
}
