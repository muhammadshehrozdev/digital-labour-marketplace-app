// Module 10: who sees what of the arrivals (services/visits/views.js). Every key of every viewer is written here: a new field needs a decision.
import { describe, test, expect } from 'vitest';
import { visitFields, visitListView } from '../../services/visits/views.js';

const at = (text) => new Date(`${text}:00+05:00`);
const NOW = at('2027-01-05T10:00');
const booking = (more = {}) => ({
  status: 'accepted', preferredDate: '2027-01-04', scheduledStart: at('2027-01-04T09:00'), acceptedAt: at('2027-01-03T10:00'), skillId: 'elec_wiring', category: 'electrical_solar', noShow: {}, dispute: {},
  customerConfirmedAt: null, workerConfirmedAt: null, checkIn: { required: true, firstAt: at('2027-01-04T09:00'), lastDay: '2027-01-05', provenDay: null }, ...more,
});
const visit = (more = {}) => ({
  _id: 'v', booking: 'b', bookingCode: 'BK-2027-000001', version: 7, code: '4711', codeTries: 2, codeShownAt: at('2027-01-04T08:00'), codesMade: { day: '2027-01-04', count: 1 },
  place: { lat: 33.68441, lon: 73.04792, radius: 15 }, placeSavedAt: at('2027-01-03T12:00'), placeDeletedAt: null,
  days: [
    { day: '2027-01-04', arrival: { at: at('2027-01-04T09:00'), pressedAt: at('2027-01-04T09:00'), late: false, by: 'worker', proof: 'word', noCode: 'refuses', clientId: 'c1', place: 'far', placeAt: at('2027-01-04T09:00') }, customerSays: { here: false, at: at('2027-01-04T10:00'), noAt: at('2027-01-04T10:00') }, checklists: [{ at: at('2027-01-04T09:05'), answers: [{ item: 'ladder', answer: 'done' }] }], end: { at: at('2027-01-04T17:00'), pressedAt: at('2027-01-04T17:00'), late: false, how: 'pressed', clientId: 'c2' } },
    { day: '2027-01-05', arrival: { at: at('2027-01-05T09:00'), pressedAt: at('2027-01-05T09:00'), late: false, by: 'worker', proof: 'word', noCode: 'other', clientId: 'c3', place: 'unclear', placeAt: at('2027-01-05T09:00') }, customerSays: null, checklists: [], end: null },
  ], ...more,
});
const report = { _id: 'r1', code: 'SR-2027-000001', booking: 'b', bookingCode: 'BK-2027-000001', user: 'u1', role: 'worker', kind: 'danger', text: 'words', at: NOW, status: 'open' };
const show = (viewer, more = {}) => visitFields(booking(more.booking), visit(more.visit), { viewer, now: NOW, reports: [report], record: { state: 'sealed', count: 3, problems: [] } });
const DAY = ['at', 'by', 'day', 'end', 'late', 'open', 'pressedAt', 'proof', 'provenAt'];
const keys = (o) => Object.keys(o).sort();

describe('the keys of each viewer', () => {
  test('the worker', () => {
    const f = show('worker');
    expect(keys(f)).toEqual(['safetyItems', 'safetyReports', 'visit', 'visitActions']);
    expect(keys(f.visit)).toEqual(['codeLocked', 'codeTriesLeft', 'days', 'lastDay', 'needsCheckIn', 'placeSaved']);
    expect(keys(f.visit.days[0])).toEqual([...DAY, 'checklist', 'customerSays', 'place'].sort());
    expect(f.visit.days.map((d) => d.open)).toEqual([false, true]);
    expect(JSON.stringify(f)).not.toMatch(/4711|refuses|33\.68|73\.04|clientId|codeShownAt|noAt/);
    expect(keys(f.safetyReports[0])).toEqual(['_id', 'at', 'closedAt', 'code', 'kind', 'reply', 'status', 'text']);
  });
  test('the customer: the code, but no far, no cannot tell, no reason, no safety list', () => {
    const f = show('customer');
    expect(keys(f.visit)).toEqual(['code', 'codeLocked', 'days', 'lastDay', 'needsCheckIn', 'placeSaved', 'question']);
    expect(keys(f.visit.days[0])).toEqual([...DAY, 'customerSays'].sort());
    expect(f.visit).toMatchObject({ code: '4711', question: '2027-01-05' });
    expect(JSON.stringify(f.visit)).not.toMatch(/far|unclear|refuses|ladder|33\.68|73\.04|clientId|noAt|Tries/);
  });
  test('an admin: everything except the code and the coordinates', () => {
    const f = show('admin');
    expect(keys(f)).toEqual(['safetyItems', 'safetyReports', 'visit', 'visitActions', 'visitRecord']);
    expect(keys(f.visit)).toEqual(['codeShownAt', 'days', 'lastDay', 'needsCheckIn', 'placeDeletedAt', 'placeSavedAt', 'wrongTries']);
    expect(keys(f.visit.days[0])).toEqual([...DAY, 'checklist', 'customerSays', 'noCode', 'place', 'placeAt', 'provenBy'].sort());
    expect(f.visitActions).toEqual([]);
    expect(f.safetyReports[0]).toMatchObject({ role: 'worker', booking: { _id: 'b', code: 'BK-2027-000001' } });
    expect(JSON.stringify(f)).not.toMatch(/4711|33\.68|73\.04|clientId/);
  });
});
test('the code is shown only while accepted, and not on a day with a confirmed arrival', () => {
  expect(show('customer', { booking: { status: 'completed' } }).visit.code).toBeNull();
  expect(show('customer', { booking: { status: 'cancelled' } }).visit.code).toBeNull();
  const proven = visit();
  proven.days[1].arrival = { ...proven.days[1].arrival, proof: 'customer', provenAt: NOW, provenBy: 'customer' };
  expect(show('customer', { visit: { days: proven.days } }).visit.code).toBeNull();
  expect(show('customer', { visit: { codeTries: 5 } }).visit).toMatchObject({ code: '4711', codeLocked: true });
});
test('a booking from before Module 10: null, in the list too', () => {
  const b = booking({ checkIn: undefined });
  expect(visitFields(b, null, { viewer: 'worker', now: NOW })).toEqual({ visit: null, visitActions: ['report'], safetyItems: expect.any(Array), safetyReports: [] });
  expect(visitListView(b)).toBeNull();
  expect(visitListView(booking())).toEqual({ needsCheckIn: false, lastDay: '2027-01-05' });
});
