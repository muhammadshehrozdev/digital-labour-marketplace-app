// The contact-info check (Module 4). PURE.
// Booking descriptions, review comments and worker replies may not contain contact details, so nobody
// can pass a phone number before a booking is accepted.
// Rejected: an email address, a web link, a CNIC-like number (#####-#######-#), or 10 or more digits
// once spaces, dots, dashes and similar separators are removed (except the two sides of a budget range).
// Western, Urdu and Arabic digits all count.
// A budget RANGE ("15000-20000", "15,000 - 20,000") is two amounts, not one number:
// see splitRanges(). Known limit (documented): numbers written as words ("zero three zero zero ...") are not caught.
import { toWesternDigits } from '../skillExtractor/normalize.js';

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]{2,}/u;
const LINK = /(?:https?:\/\/|www\.|wa\.me\/|\b[a-z0-9-]+\.(?:com|net|org|pk|io|co|me|info|biz|app|link|ly|site|online|store|xyz)\b)/iu;
const CNIC_LIKE = /\d{5}\s*[-‐-―]?\s*\d{7}\s*[-‐-―]?\s*\d/u;
// separators people put between digits: spaces (any kind), dots, dashes, brackets, slashes, plus, commas
const SEPARATORS = /[\s.\-‐-―_()[\]{}/\\+,،·٫٬]/gu;
const LONG_DIGITS = /\d{10,}/u;

// A budget amount: 3 to 6 digits, not starting with 0; thousands commas allowed ("15,000", "150,000", and the
// Pakistani "1,50,000"). Two amounts joined by a range dash: -, –, — or ~ with optional spaces.
const AMOUNT = String.raw`(?:[1-9]\d{0,2},\d{3}|[1-9],\d{2},\d{3}|[1-9]\d{2,5})`;
const RANGE = new RegExp(String.raw`(${AMOUNT})\s*[-–—~]\s*(${AMOUNT})`, 'gu');
const SEPARATOR_CHAR = new RegExp(SEPARATORS.source, 'u'); // one character, no "g" flag (no lastIndex state)
const DIGIT_CHAR = /\d/u;
const STEP = 50; // budgets are round amounts; phone-number halves almost never are

// The nearest character before `from` or from `from` on (step +1) that is not a separator, or ''.
// A plain loop, so a long run of spaces costs one pass (a regex here was quadratic).
function nextNonSeparator(text, from, step) {
  for (let i = from; i >= 0 && i < text.length; i += step) if (!SEPARATOR_CHAR.test(text[i])) return text[i];
  return '';
}

// Keeps the two sides of a budget range apart ("15000-20000" -> "15000|20000"), so the 10-digit test below does not
// read them as one number. Only when left < right <= 10 x left, both are multiples of 50, and no other digit touches
// the range (also across separators): "0300 500-4999", "051 500-4999" and "30012-34567" stay one number.
// Everything else is returned unchanged.
function splitRanges(text) {
  return text.replace(RANGE, (match, left, right, offset, whole) => {
    if (DIGIT_CHAR.test(nextNonSeparator(whole, offset - 1, -1)) || DIGIT_CHAR.test(nextNonSeparator(whole, offset + match.length, 1))) return match;
    const low = Number(left.replace(/,/gu, ''));
    const high = Number(right.replace(/,/gu, ''));
    return low < high && high <= 10 * low && low % STEP === 0 && high % STEP === 0 ? `${left}|${right}` : match;
  });
}

// Returns the kind of contact detail found ('email' | 'link' | 'cnic' | 'number'), or null.
export function findContactInfo(text) {
  if (typeof text !== 'string' || text.trim() === '') return null;
  const plain = toWesternDigits(text.normalize('NFKC'));
  if (EMAIL.test(plain)) return 'email';
  if (LINK.test(plain)) return 'link';
  if (CNIC_LIKE.test(plain)) return 'cnic';
  if (LONG_DIGITS.test(splitRanges(plain).replace(SEPARATORS, ''))) return 'number';
  return null;
}

export const hasContactInfo = (text) => findContactInfo(text) !== null;

// A phone number in one form for comparison (BOOKING_SELF): digits only, +92 / 0092 / 92 -> 0.
export function normalizePhone(value) {
  const digits = toWesternDigits(String(value ?? '')).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0092')) return `0${digits.slice(4)}`;
  if (digits.startsWith('92') && digits.length === 12) return `0${digits.slice(2)}`;
  return digits;
}

// wa.me link from a stored Pakistani number (03XXXXXXXXX -> 923XXXXXXXXX).
export function whatsappLink(value) {
  const phone = normalizePhone(value);
  if (!/^03\d{9}$/.test(phone)) return null;
  return `https://wa.me/92${phone.slice(1)}`;
}
