import { z } from 'zod';
import { name, email, phone, newPassword, preferredLanguage, PASSWORD_MAX_BYTES } from './common.js';

// Public registration: only worker or customer. Admins come only from
// scripts/createAdmin.js. Unknown keys are rejected (.strict()).
export const registerSchema = z
  .object({
    name,
    email,
    password: newPassword,
    phone,
    role: z.enum(['worker', 'customer'], { error: 'ROLE_INVALID' }).default('worker'),
    // The language the visitor chose before registering, so it is saved from the start.
    preferredLanguage: preferredLanguage.optional(),
  })
  .strict();

// Login does not apply the new length rule (older accounts may have shorter passwords),
// but it still rejects non-strings and values bcrypt cannot handle.
export const loginSchema = z
  .object({
    email,
    password: z
      .string({ error: 'PASSWORD_REQUIRED' })
      .min(1, 'PASSWORD_REQUIRED')
      .refine((pw) => Buffer.byteLength(pw, 'utf8') <= PASSWORD_MAX_BYTES, { message: 'PASSWORD_TOO_LONG' }),
  })
  .strict();
