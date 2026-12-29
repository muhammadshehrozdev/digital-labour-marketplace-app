// The accepted jobs of today and the next two days, kept in this phone for an app that is opened without internet. Only: id, code of the booking,
// skill, day, time and area. No name, no phone number, no arrival code. Log out, or another person who logs in, deletes them.
import { addDays, pktDay } from '../booking/bookingText';

const KEY = 'dlm.jobs';
const MAX_AGE_MS = 5 * 24 * 60 * 60 * 1000;
export function clearSavedJobs() {
  try { window.localStorage.removeItem(KEY); } catch { /* storage is blocked: there is nothing to delete */ }
}
const read = () => { try { return JSON.parse(window.localStorage.getItem(KEY) ?? 'null'); } catch { return null; } };
const isOld = (saved) => !(Date.now() - saved.savedAt < MAX_AGE_MS);
export const lastSaved = () => { const at = Number(read()?.savedAt); return Number.isFinite(at) ? at : 0; };
export function dropOldJobs() { const saved = read(); if (saved && isOld(saved)) clearSavedJobs(); }
// skillName: the name in the language of the website now
export function saveJobs(userId, bookings, skillName) {
  const last = addDays(pktDay(), 2);
  const jobs = bookings.filter((b) => b.status === 'accepted' && b.visit && b.preferredDate <= last).map((b) => ({
    _id: b._id, code: b.code, skill: skillName({ skillId: b.skillId, name: b.skillName }), category: b.category, preferredDate: b.preferredDate, timeSlot: b.timeSlot,
    area: b.area, city: b.city, lastDay: b.visit.lastDay ?? null,
  }));
  if (jobs.length === 0) { clearSavedJobs(); return; }
  try { window.localStorage.setItem(KEY, JSON.stringify({ userId, savedAt: Date.now(), jobs })); } catch { /* full or blocked: then there is no offline page */ }
}
// -> { userId, jobs } or null
export function savedJobs() {
  const saved = read();
  if (typeof saved?.userId !== 'string' || !Array.isArray(saved.jobs) || saved.jobs.length === 0 || isOld(saved)) return null;
  return { userId: saved.userId, jobs: saved.jobs };
}
