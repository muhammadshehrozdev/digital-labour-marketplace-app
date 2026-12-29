// Rate limit for login and register.
// Counts only FAILED attempts (status >= 400) per IP address in 15 minutes,
// so normal users are not blocked, but password guessing is slowed down.
// Note: the default store is in memory, one per server instance. On Vercel
// that is only partial protection; the per-account lockout (User model) and a
// Vercel Firewall rule are the real protection.
import rateLimit from 'express-rate-limit';
import { errorBody } from '../utils/httpError.js';

export function createAuthLimiter({ limit }) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: errorBody('RATE_LIMIT_AUTH'),
  });
}

// Evidence uploads: at most `limit` uploads per IP address per 15 minutes (all attempts count).
export function createUploadLimiter({ limit }) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: errorBody('RATE_LIMIT_UPLOAD'),
  });
}

// The public receipt check (Module 8): at most `limit` checks per IP address per 15 minutes.
export function createCheckLimiter({ limit }) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: errorBody('RATE_LIMIT_CHECK'),
  });
}
