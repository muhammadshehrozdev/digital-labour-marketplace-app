// Module 10: synthetic answers of the server for the tests of the arrival and safety screens, and a fake location of the phone.
import { AxiosError } from 'axios';
import { publicSafety } from '../../../backend/config/safety.js';
import { addDays, pktDay } from '../features/booking/bookingText';
import { asCustomer, asWorker, booking } from './module9Fixtures';

export const TODAY = pktDay();
export const YESTERDAY = addDays(TODAY, -1);
export const at = (day, time) => new Date(`${day}T${time}:00+05:00`).toISOString(); // the clock of Pakistan
export const SAFETY = publicSafety();
export const dayRow = (extra = {}) => ({ day: TODAY, at: at(TODAY, '09:05'), pressedAt: at(TODAY, '09:05'), late: false, by: 'worker', proof: 'code', provenAt: at(TODAY, '09:05'), open: true, end: null, ...extra });
export const workerDay = (extra = {}) => dayRow({ place: null, customerSays: null, checklist: null, ...extra });
export const customerDay = (extra = {}) => dayRow({ customerSays: null, ...extra });

const accepted = { _id: 'b1', status: 'accepted', preferredDate: TODAY, safetyItems: ['power_off', 'ladder'], safetyReports: [] };
export const forWorker = ({ visit = {}, actions = [], visitActions = ['arrive', 'report'], ...extra } = {}) => booking({
  ...accepted, actions, visitActions, visit: { needsCheckIn: true, lastDay: null, days: [], codeTriesLeft: 5, codeLocked: false, placeSaved: false, ...visit }, ...extra,
});
export const forCustomer = ({ visit = {}, actions = [], visitActions = ['say_arrived', 'new_code', 'place', 'report'], ...extra } = {}) => booking({
  ...accepted, actions, visitActions, visit: { needsCheckIn: true, lastDay: null, code: '4071', codeLocked: false, placeSaved: false, question: null, days: [], ...visit }, ...extra,
});
export const arrivedWorker = (day = {}, extra = {}) => forWorker({ visit: { needsCheckIn: false, lastDay: TODAY, days: [workerDay(day)] }, visitActions: ['end_day', 'checklist', 'report'], actions: ['confirm_done'], ...extra });
const ok = (data) => ({ status: 200, data });
export const workerApi = (b, extra = {}) => asWorker({ 'GET /meta/safety': ok(SAFETY), 'GET /bookings/b1': ok({ booking: b }), ...extra });
export const customerApi = (b, extra = {}) => asCustomer({ 'GET /meta/safety': ok(SAFETY), 'GET /bookings/b1': ok({ booking: b }), ...extra });
export const answer = (b, arrival) => ok({ booking: b, ...(arrival ? { arrival: { day: TODAY, proof: 'word', place: null, codeDidNotFit: false, ...arrival } } : {}) });
export const noInternet = (config) => { throw new AxiosError('Network Error', 'ERR_NETWORK', config); };

// The location of a pretend phone. answers: what each getCurrentPosition says, in order: { lat, lon, radius } or an error code (1 denied, 2 failed, 3 too slow).
export const asked = [];
export function phonePlace(...answers) {
  asked.length = 0;
  const say = [...answers];
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: say.length === 0 ? undefined : {
      getCurrentPosition: (good, bad, options) => {
        asked.push(options);
        const next = say.length > 1 ? say.shift() : say[0];
        if (next === 'never') return;
        if (typeof next === 'number') bad({ code: next });
        else good({ coords: { latitude: next.lat, longitude: next.lon, accuracy: next.radius } });
      },
    },
  });
}
export const HERE = { lat: 33.684422, lon: 73.047911, radius: 18 };
