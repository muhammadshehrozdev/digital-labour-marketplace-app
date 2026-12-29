// One entry of a work record (Module 8, format "dlm-record-1"). PURE: no database, no clock, no random numbers.
//
//   content   = { partName: plain JSON value, ... }                 what services/record/events.js makes
//   parts     = { partName: sha256(canonical([salt, partName, value])) }
//   entryHash = sha256(canonical({ format, booking, n, key, kind, eventAt, sealedAt, prev, salt, parts }))
//
// Why parts: a change can be named ("price") without storing a second copy. Why a salt: a price could be guessed from its
// hash without one. `prev` is the entryHash of the entry before it (64 zeros for the first), so the entries are linked.
// If anything here changes, the format gets a new name.
import { createHash } from 'node:crypto';
import { canonical } from '../auditChain.js';

export const RECORD_FORMAT = 'dlm-record-1';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// ISO text with milliseconds, or null for something that is not a date.
export function isoTime(value) {
  if (value === null || value === undefined) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// Only plain JSON values: dates as ISO text, ids as text, null for undefined. The same value then gives the same hash after
// a round trip through MongoDB. Half an emoji (a lone surrogate) becomes the replacement character, as MongoDB does it.
export function plain(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.toWellFormed();
  if (value instanceof Date) return isoTime(value);
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value === 'object') {
    if (typeof value.toHexString === 'function') return value.toHexString();
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
  }
  return value;
}

export const partHash = (salt, name, value) => sha256(canonical([salt, name, value]));
export const partHashes = (salt, content) => Object.fromEntries(Object.entries(content ?? {}).map(([name, value]) => [name, partHash(salt, name, value)]));

export function entryHashOf({ booking, n, key, kind, eventAt, sealedAt, prev, salt, parts }) {
  return sha256(canonical({ format: RECORD_FORMAT, booking, n, key, kind, eventAt: isoTime(eventAt), sealedAt: isoTime(sealedAt), prev, salt, parts }));
}

// The hash from the content itself: another value than the stored one means that something in the entry was changed.
export const recomputedHash = (entry) => entryHashOf({ ...entry, parts: partHashes(entry.salt, entry.content) });

export function buildEntry({ booking, n, key, kind, eventAt, sealedAt, prev, salt, content }) {
  const value = plain(content);
  const entry = { booking, n, key, kind, eventAt: isoTime(eventAt), sealedAt: isoTime(sealedAt), prev, salt, content: value, parts: partHashes(salt, value) };
  return { ...entry, entryHash: entryHashOf(entry) };
}

// ---- the short code of a hash: its first 100 bits as 20 symbols (no I, L, O, U: they are easy to mix up) ----
const SYMBOLS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE = new RegExp(`^[${SYMBOLS}]{20}$`);

export function shortCode(hash) {
  let bits = BigInt(`0x${String(hash).slice(0, 25)}`);
  let code = '';
  for (let i = 0; i < 20; i += 1) {
    code = SYMBOLS[Number(bits & 31n)] + code;
    bits >>= 5n;
  }
  return code;
}
export const isShortCode = (text) => typeof text === 'string' && CODE.test(text);
export const showCode = (code) => code.match(/.{1,4}/g).join('-');

// A code typed from paper: spaces, dashes and small letters do not matter; O is read as 0, I and L as 1. null = not a code.
export function normalizeCode(text) {
  if (typeof text !== 'string' || text.length > 60) return null;
  const code = text.toUpperCase().replace(/[\s-]/g, '').replaceAll('O', '0').replace(/[IL]/g, '1');
  return isShortCode(code) ? code : null;
}
