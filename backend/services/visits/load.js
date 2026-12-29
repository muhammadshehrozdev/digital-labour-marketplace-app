// Reads what the pages of a booking need of Module 10. Only the customer's own page loads the code, and nothing here loads the place.
import { pktDate } from '../booking/schedule.js';
import { reportsOf } from './reports.js';
import { visitFields } from './views.js';
import { checkVisitOf } from './visitRecord.js';
import { quietly } from './forget.js';
import { codeWasShown, ensureVisit, withCopy } from './visits.js';

// For one of the two people: -> { b, fields }. b is the booking with a repaired copy, so that the buttons of the page are right.
export async function visitForPerson(b, { viewer, userId, now }) {
  const visit = await ensureVisit(b, viewer === 'customer' ? '+code' : '');
  const booking = (await quietly('the copy', b, () => withCopy(b, visit))) ?? b;
  const reports = await reportsOf(b._id, userId);
  const fields = visitFields(booking, visit, { viewer, now, reports });
  if (fields.visit?.code) await codeWasShown(booking, visit, pktDate(now), now);
  return { b: booking, fields };
}

// For an admin: also the state of the sealed record, checked now.
export async function visitForAdmin(b, { now }) {
  const { visit, reports, result } = await checkVisitOf(b._id, { now });
  return visitFields(b, visit, { viewer: 'admin', now, reports, record: result });
}
