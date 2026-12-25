// A very long text must not keep the server busy. The length check stops
// the later checks (the contact check and the CNIC check) as soon as a text is too long (zod `abort: true`), and the
// contact check itself stays fast on long input (the budget-range neighbour scan is linear).
import { describe, test, expect } from 'vitest';
import { performance } from 'node:perf_hooks';
import { findContactInfo } from '../../services/booking/contactInfo.js';
import { analyzeSchema, createJobSchema } from '../../validators/jobRequests.js';
import { createBookingSchema, replySchema, reviewSchema } from '../../validators/bookings.js';
import { disputePaymentSchema, priceGuideCreateSchema } from '../../validators/wage.js';

const issuesOf = (schema, field, value) => {
  const r = schema.safeParse({ [field]: value });
  return r.success ? [] : r.error.issues.filter((i) => i.path[0] === field).map((i) => i.message);
};
const timed = (fn) => {
  const start = performance.now();
  const value = fn();
  return { value, ms: performance.now() - start };
};

describe('long texts are refused quickly', () => {
  test.each([
    [analyzeSchema, 'text'], [createJobSchema, 'description'], [createJobSchema, 'area'],
    [createBookingSchema, 'description'], [createBookingSchema, 'area'], [replySchema, 'text'], [reviewSchema, 'comment'],
    [disputePaymentSchema, 'note'], [priceGuideCreateSchema, 'sourceNote'],
  ])('%#: a text far over the limit gives only TEXT_TOO_LONG, without running the contact check', (schema, field) => {
    // with a phone number inside: before the fix the contact check also ran and added TEXT_HAS_CONTACT_INFO
    expect(issuesOf(schema, field, `${'a'.repeat(5000)} 0300 1234567`)).toEqual(['TEXT_TOO_LONG']);
    // 30,000 letters: the e-mail pattern took seconds on this before the fix
    const { value, ms } = timed(() => issuesOf(schema, field, 'a'.repeat(30000)));
    expect(value).toEqual(['TEXT_TOO_LONG']);
    expect(ms).toBeLessThan(300);
  });

  test('a text within the limit is still checked for contact details', () => {
    expect(issuesOf(analyzeSchema, 'text', 'Call 0300 1234567 for the AC')).toEqual(['TEXT_HAS_CONTACT_INFO']);
    expect(issuesOf(createBookingSchema, 'description', 'mera number 0300-1234567')).toEqual(['TEXT_HAS_CONTACT_INFO']);
  });

  test('the contact check alone stays fast on long text with many budget ranges (the neighbour scan is linear)', () => {
    const long = `x${' '.repeat(20000)}a ${'a 1500-2000 '.repeat(10)}`;
    const { value, ms } = timed(() => findContactInfo(long));
    expect(value).toBeNull();
    expect(ms).toBeLessThan(300);
  });
});
