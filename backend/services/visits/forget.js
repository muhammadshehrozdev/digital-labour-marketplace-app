// Deleting what is private (Module 10): the saved place of the work, and the code. Quietly: it never stops the closing of a booking.
import mongoose from 'mongoose';
import Booking from '../../models/Booking.js';
import JobVisit from '../../models/JobVisit.js';
import { placeIsOld } from './rules.js';

const trusted = (value) => mongoose.trusted(value);

// Everything beside a step itself: it never stops the step. The booking code and the kind of error only.
export async function quietly(what, b, run) {
  try {
    return await run();
  } catch (err) {
    console.error(`arrival ${b?.code}: ${what} failed (${err?.name ?? 'Error'})`);
    return null;
  }
}

// The booking is closed: the saved place and the code are deleted. Called for every way of closing (afterClose).
export const forgetVisit = (b, now) => quietly('deleting the place and the code', b, async () => {
  if (!b.checkIn?.required) return;
  await JobVisit.updateOne({ booking: b._id, place: trusted({ $exists: true }) }, { $unset: { place: 1 }, $set: { placeDeletedAt: now }, $inc: { version: 1 } });
  await JobVisit.updateOne({ booking: b._id }, { $unset: { code: 1 }, $inc: { version: 1 } });
});

// The daily job: places of bookings that are closed, and of open ones whose planned day and last arrival are more than a week ago.
export async function deleteOldPlaces({ now }) {
  let deleted = 0;
  for await (const v of JobVisit.find({ placeSavedAt: trusted({ $gt: new Date(0) }), place: trusted({ $exists: true }) }).select('booking').lean().cursor()) {
    const b = await Booking.findById(v.booking).select('status preferredDate checkIn').lean();
    if (b?.status === 'accepted' && !placeIsOld(b, now)) continue;
    const { modifiedCount } = await JobVisit.updateOne({ _id: v._id, place: trusted({ $exists: true }) }, { $unset: { place: 1, ...(b?.status === 'accepted' ? {} : { code: 1 }) }, $set: { placeDeletedAt: now }, $inc: { version: 1 } });
    deleted += modifiedCount;
  }
  return { deleted };
}
