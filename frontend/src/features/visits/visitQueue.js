// "I have arrived" and "Finished for today" without internet: kept in this phone (localStorage, per user) and sent later, one after the other.
// Only the user who pressed can send or see an entry. Sent or finally refused: the code and the place are deleted from the phone at once.
import { useSyncExternalStore } from 'react';
import API from '../../api';
import { apiError, noAnswer } from '../../utils/apiErrors';
import { getConnectivity } from '../app/connectivity';
import { dropOldJobs, lastSaved } from './savedJobs';

export const QUEUE_MAX = 10;
export const QUEUE_HOURS = 72;
const KINDS = ['check-in', 'day-end'];
const key = (userId) => `dlm.visits.${userId}`;
const NOTHING = Object.freeze([]);
const listeners = new Set();
const emit = () => listeners.forEach((listener) => listener());
let cache = { raw: null, list: NOTHING };
let sent = 0; // grows with every entry that was sent: open pages then ask again
let owner = null; // the user who is logged in now
let running = null;

const isEntry = (e) => Boolean(e) && typeof e.clientId === 'string' && typeof e.bookingId === 'string' && KINDS.includes(e.kind) && !Number.isNaN(Date.parse(e.pressedAt));
export function readQueue(userId) {
  if (!userId) return NOTHING;
  try {
    const raw = window.localStorage.getItem(key(userId));
    if (!raw) return NOTHING;
    if (raw !== cache.raw) {
      const list = JSON.parse(raw);
      cache = { raw, list: Array.isArray(list) ? list.filter(isEntry) : NOTHING };
    }
    return cache.list;
  } catch {
    return NOTHING;
  }
}
function write(userId, list) {
  try {
    if (list.length === 0) window.localStorage.removeItem(key(userId));
    else window.localStorage.setItem(key(userId), JSON.stringify(list));
    emit();
    return true;
  } catch {
    return false; // storage full or blocked: the page says so
  }
}
const without = (userId, clientId) => readQueue(userId).filter((e) => e.clientId !== clientId);

// entry: { clientId, bookingId, bookingCode, kind, pressedAt, body }. false = this phone cannot keep it.
// keptAt: from when the 72 hours count. A phone whose battery was empty can stand in the year 2024; then the last time that we know is right
// counts, which is when this phone last saved the jobs. Otherwise the arrival would be "too old" as soon as the network sets the clock.
export function keep(userId, entry) {
  const list = without(userId, entry.clientId);
  return Boolean(userId) && list.length < QUEUE_MAX && write(userId, [...list, { ...entry, keptAt: Math.max(Date.now(), lastSaved()) }]);
}
export const forget = (userId, clientId) => write(userId, without(userId, clientId)); // "I have read it" at a refusal
function refuse(userId, { clientId, bookingId, bookingCode, kind, pressedAt }, error) {
  write(userId, [...without(userId, clientId), { clientId, bookingId, bookingCode, kind, pressedAt, refused: error }]);
}
const tooOld = (e) => Date.now() - (e.keptAt ?? Date.parse(e.pressedAt)) > QUEUE_HOURS * 60 * 60 * 1000;
const refuseOld = (userId) => readQueue(userId).filter((e) => !e.refused && tooOld(e)).forEach((e) => refuse(userId, e, { key: 'visits.queue.tooOld' }));
// At every start of the website, whoever is logged in, or nobody: what is too old loses its code and its place, and old saved jobs go.
export function tidyPhone() {
  dropOldJobs();
  try {
    Object.keys(window.localStorage).filter((k) => k.startsWith(key(''))).forEach((k) => refuseOld(k.slice(key('').length)));
  } catch { /* storage is blocked: there is nothing to delete */ }
}

export const setQueueOwner = (userId) => { owner = userId; };
const post = (e) => API.post(`/bookings/${encodeURIComponent(e.bookingId)}/${e.kind}`, { ...e.body, clientId: e.clientId, pressedAt: e.pressedAt, sentAt: new Date().toISOString() });
const tryLater = (err) => noAnswer(err) || err.response.status === 401 || err.response.status === 429 || err.response.status >= 500;
// 403 or 404 can be the answer for ANOTHER person who logged in in a second tab (one browser has one login). Then nothing was decided.
async function wrongPerson(userId, err) {
  if (![403, 404].includes(err.response.status)) return false;
  try {
    return (await API.get('/auth/session')).data?.user?._id !== userId;
  } catch {
    return true; // not known: try later
  }
}

async function sendAll(userId) {
  const done = [];
  refuseOld(userId);
  for (const e of readQueue(userId).filter((x) => !x.refused)) {
    if (owner !== userId) break;
    try {
      await post(e);
    } catch (err) {
      if (owner !== userId || tryLater(err) || await wrongPerson(userId, err)) break; // it stays in the phone
      refuse(userId, e, apiError(err));
      continue;
    }
    write(userId, without(userId, e.clientId));
    done.push(e);
  }
  if (done.length > 0) { sent += 1; emit(); }
  return done;
}
// -> the entries that were sent. Two calls at the same time send once.
export function sendWaiting(userId) {
  if (running?.userId !== userId) {
    const promise = sendAll(userId).finally(() => { if (running?.promise === promise) running = null; });
    running = { userId, promise };
  }
  return running.promise;
}

// One press. -> the answer of the server, or { kept: true | false } when there is no connection. A refusal of the server is thrown.
export async function sendOrKeep(userId, entry) {
  const before = () => readQueue(userId).some((e) => !e.refused && e.bookingId === entry.bookingId);
  if (getConnectivity().online) {
    if (before()) await sendWaiting(userId); // the order of the presses stays
    if (!before()) {
      try {
        return (await API.post(`/bookings/${encodeURIComponent(entry.bookingId)}/${entry.kind}`, { ...entry.body, clientId: entry.clientId })).data;
      } catch (err) {
        if (!noAnswer(err)) throw err;
      }
    }
  }
  return { kept: keep(userId, entry) };
}

const subscribe = (listener) => {
  listeners.add(listener);
  window.addEventListener('storage', listener); // another tab
  return () => { listeners.delete(listener); window.removeEventListener('storage', listener); };
};
export const useVisitQueue = (userId) => useSyncExternalStore(subscribe, () => readQueue(userId));
export const useSentCount = () => useSyncExternalStore(subscribe, () => sent);
