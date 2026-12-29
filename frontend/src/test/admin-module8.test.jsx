// Module 8 admin screens: "Work records" (the key warning, the last daily check, Check now with progress, problems in
// plain words, the checkpoint file, photo space, reported photos) and the record inside the booking drawer. Synthetic data only.
import { afterEach, beforeAll, describe, test, expect, vi } from 'vitest';
import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, me } from './mockApi';
import { renderAt } from './renderApp';

const PROBLEM = { booking: 'BK-2026-000003', bookingId: 'b3', state: 'changed', problems: [{ code: 'booking_differs', n: 2, key: 'agreement:1', part: 'price' }] };
const LOG_OK = { ok: true, count: 40, badSeq: null, problemCode: null };
const STATES = (extra = {}) => ({ sealed: 0, waiting: 0, incomplete: 0, changed: 0, none: 0, ...extra });
const OVERVIEW = (extra = {}) => ({
  key: { state: 'ok', keyId: '0a1b2c3d' }, startedAt: '2026-12-01T00:00:00.000Z',
  lastCheck: { at: '2026-12-25T01:00:00.000Z', checked: 12, finished: true, complete: true, states: STATES({ sealed: 12 }), log: LOG_OK, found: [] },
  entries: 57, unsigned: 0, space: { bytes: 5 * 1024 * 1024, count: 9, limit: 300 * 1024 * 1024 }, reportsWaiting: 0, ...extra,
});
const base = (extra = {}) => ({
  'GET /auth/me': me('admin', { _id: 'admin1', name: 'Test Admin' }), 'GET /admin/records': { status: 200, data: OVERVIEW() },
  'GET /admin/work-photos': { status: 200, data: { items: [], total: 0 } }, ...extra,
});
const open = async (routes) => {
  const calls = mockApi(base(routes));
  renderAt('/admin/records');
  await screen.findByRole('heading', { level: 1, name: 'Work records' });
  return { calls, user: userEvent.setup() };
};
beforeAll(() => Promise.all([import('../pages/admin/AdminRecords'), import('../pages/admin/AdminBookings')]));
afterEach(() => vi.restoreAllMocks());

describe('work records (/admin/records)', () => {
  test('the numbers, the last daily check, and the link in the menu', async () => {
    await open();
    expect(within(await screen.findByRole('navigation', { name: 'Admin' })).getByRole('link', { name: 'Work records' })).toHaveAttribute('href', '/admin/records');
    const numbers = await screen.findByRole('region', { name: 'Numbers' });
    for (const text of ['0a1b2c3d', '57', '5 of 300 MB']) expect(numbers).toHaveTextContent(text);
    const last = screen.getByRole('region', { name: 'Last daily check' });
    expect(last).toHaveTextContent('12 bookings checked.');
    // the date is isolated: in Urdu the browser would otherwise draw the number of bookings next to the time ("10711:43")
    expect(last.textContent).toMatch(/\u2068[^\u2069]*2026[^\u2069]*\u2069: 12 bookings checked\./);
    expect(last).toHaveTextContent('Nothing was changed after its seal, and every step has one.');
    expect(last).toHaveTextContent('The audit log is as it was written.');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(await screen.findByText('No reported photo is waiting.')).toBeInTheDocument();
  });

  test('Urdu: the used space keeps its unit ("1 MB", not "MB 1")', async () => {
    mockApi(base({ 'GET /admin/records': { status: 200, data: OVERVIEW({ space: { bytes: 1024 * 1024, count: 1, limit: 300 * 1024 * 1024 } }) } }));
    renderAt('/admin/records', { language: 'ur' });
    // U+200E before the number: without it the browser takes the number for a part of the Urdu words before it and draws it
    // on the other side of "MB" (the real drawing is checked in e2e/module8.e2e.js)
    expect(await screen.findByText('300 میں سے \u200e1 MB')).toBeInTheDocument();
  });

  test.each([['missing', 'The seal key is missing on the server.'], ['invalid', 'The seal key on the server is wrong.']])('a red warning when the key is %s; no check ever ran', async (state, text) => {
    await open({ 'GET /admin/records': { status: 200, data: OVERVIEW({ key: { state, keyId: null }, lastCheck: null }) } });
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.getByText('The daily check has not run yet.')).toBeInTheDocument();
  });

  test('the daily check did not reach every booking yet: no good news, but also no alarm', async () => {
    await open({ 'GET /admin/records': { status: 200, data: OVERVIEW({ lastCheck: { at: '2026-12-25T01:00:00.000Z', checked: 12, finished: false, complete: false, states: STATES({ sealed: 12 }), log: LOG_OK, found: [] } }) } });
    const last = await screen.findByRole('region', { name: 'Last daily check' });
    expect(last).toHaveTextContent('It did not reach every booking.');
    expect(last).not.toHaveTextContent('Nothing was changed after its seal');
    expect(last).not.toHaveTextContent('Do not edit anything.');
  });
  test('Check now asks page after page, counts up, and names every problem in plain words with a link to the booking', async () => {
    const pages = {
      first: { checked: 50, states: STATES({ sealed: 49, changed: 1 }), found: [PROBLEM], next: 'BK-2026-000050', log: LOG_OK },
      'BK-2026-000050': { checked: 7, states: STATES({ sealed: 6, incomplete: 1 }), found: [{ booking: 'BK-2026-000055', bookingId: null, state: 'incomplete', problems: [{ code: 'step_not_recorded', key: 'agreement:2' }] }], next: null, log: null },
    };
    let goOn;
    const gate = new Promise((resolve) => { goOn = resolve; });
    const { calls, user } = await open({
      'GET /admin/records/check': async (config) => { const page = config.params?.after ?? 'first'; if (page !== 'first') await gate; return { status: 200, data: pages[page] }; },
      'GET /admin/bookings/b3': { status: 404, data: { code: 'BOOKING_NOT_FOUND', message: 'x' } },
    });
    await user.click(await screen.findByRole('button', { name: 'Check now' }));
    expect(await screen.findByText('Checking… 50 bookings so far')).toBeInTheDocument();
    goOn();
    const result = await screen.findByTestId('check-result');
    expect(calls.filter((c) => c.key === 'GET /admin/records/check').map((c) => c.params ?? {})).toEqual([{}, { after: 'BK-2026-000050' }]);
    expect(result).toHaveTextContent('57 bookings checked.');
    expect(result).toHaveTextContent('2 bookings need a look');
    const items = within(result).getAllByRole('listitem').filter((li) => /^BK-/.test(li.textContent));
    expect(items[0]).toHaveTextContent('BK-2026-000003');
    expect(items[0]).toHaveTextContent('Changed after the seal');
    expect(items[0]).toHaveTextContent('The booking says something else than the record: the price (step 2)');
    expect(items[1]).toHaveTextContent('The booking shows a step that is not in the record: a price was agreed');
    expect(within(items[1]).queryByRole('button')).toBeNull(); // the booking is gone
    expect(result).toHaveTextContent('Do not edit anything.');
    await user.click(within(items[0]).getByRole('button', { name: 'Open booking BK-2026-000003' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  test('a problem of the log is named; a check that stops says so and gives no result', async () => {
    const { user } = await open({ 'GET /admin/records/check': { status: 200, data: { checked: 3, states: STATES({ sealed: 3 }), found: [], next: null, log: { ok: false, count: 40, badSeq: 12, problemCode: 'content_changed' } } } });
    await user.click(await screen.findByRole('button', { name: 'Check now' }));
    const result = await screen.findByTestId('check-result');
    expect(result).toHaveTextContent('The audit log has a problem from entry 12: an entry was changed.');
    expect(result).not.toHaveTextContent('Nothing was changed after its seal'); // never good news next to a changed log
  });
  test('an error in the middle of the check is an error, not good news', async () => {
    const { user } = await open({ 'GET /admin/records/check': { status: 500, data: { code: 'SERVER_ERROR', message: 'x' } } });
    await user.click(await screen.findByRole('button', { name: 'Check now' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByTestId('check-result')).toBeNull();
  });

  test('the checkpoint: download gives the server\'s file; compare reads a file and tells the three answers', async () => {
    const file = { format: 'dlm-checkpoint-1', seq: 40, hash: 'ab', entries: 57, at: '2026-12-26T10:00:00.000Z', keyId: '0a1b2c3d', sig: 'x' };
    let answer = { result: 'match', seq: 40, at: file.at };
    const { calls, user } = await open({
      'GET /admin/records/checkpoint': { status: 200, data: file, headers: { 'content-disposition': 'attachment; filename="checkpoint-2026-12-26.json"' } },
      'POST /admin/records/checkpoint/check': () => ({ status: 200, data: answer }),
    });
    const blobs = [];
    URL.createObjectURL = (blob) => { blobs.push(blob); return 'blob:x'; };
    URL.revokeObjectURL = () => {};
    const names = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() { names.push(this.download); });
    await user.click(await screen.findByRole('button', { name: 'Download checkpoint' }));
    await waitFor(() => expect(names).toEqual(['checkpoint-2026-12-26.json']));
    expect(JSON.parse(await blobs[0].text())).toEqual(file);
    const input = screen.getByLabelText('Compare a checkpoint file');
    await user.upload(input, new File([JSON.stringify(file)], 'checkpoint.json', { type: 'application/json' }));
    expect(await screen.findByText(/^This checkpoint of 26 December 2026 matches\. Everything up to entry 40 is as it was\.$/)).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /admin/records/checkpoint/check').body).toEqual({ file });
    answer = { result: 'problem', seq: 40, at: file.at };
    await user.upload(input, new File([JSON.stringify(file)], 'checkpoint.json', { type: 'application/json' }));
    expect(await screen.findByText(/does not match\. Something before it was changed or is gone\./)).toBeInTheDocument();
    answer = { result: 'not_ours', seq: null, at: null };
    await user.upload(input, new File([JSON.stringify(file)], 'checkpoint.json', { type: 'application/json' }));
    expect(await screen.findByText('This checkpoint was not made by this website.')).toBeInTheDocument();
    await user.upload(input, new File(['not json'], 'notes.json', { type: 'application/json' }));
    expect(await screen.findByText('This is not a checkpoint file.')).toBeInTheDocument();
  });

  test('a reported photo: it is loaded only after "Show the photo"; Keep and Remove need a reason', async () => {
    const item = { _id: 'p1', booking: { _id: 'b3', code: 'BK-2026-000003', status: 'accepted' }, by: 'worker', stage: 'before', at: '2026-12-22T05:00:00.000Z', report: { by: 'customer', reason: 'person_visible', at: '2026-12-22T06:00:00.000Z' } };
    let items = [item];
    const { calls, user } = await open({
      'GET /admin/work-photos': () => ({ status: 200, data: { items, total: items.length } }),
      'PATCH /admin/work-photos/p1': () => { items = []; return { status: 200, data: { photo: { _id: 'p1', status: 'removed', report: 'removed' } } }; },
    });
    const box = await screen.findByRole('region', { name: 'Reported photos' });
    await within(box).findByText('Reported by the customer: A person can be seen');
    expect(within(box).queryByRole('img', { name: /added by/ })).toBeNull(); // every look is logged, so nothing is loaded by itself
    expect(box).toHaveTextContent('Every look at a photo is written to the audit log.');
    await user.click(within(box).getByRole('button', { name: /^Show the photo/ }));
    expect(within(box).getByRole('img', { name: 'Before the work: photo 1, added by the worker' })).toHaveAttribute('src', expect.stringMatching(/\/bookings\/b3\/photos\/p1\/file$/));
    await user.click(within(box).getByRole('button', { name: /^Remove/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove this photo?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'PATCH /admin/work-photos/p1')).toBe(false);
    await user.type(within(dialog).getByRole('textbox', { name: /^Reason/ }), 'A child can be seen.');
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'PATCH /admin/work-photos/p1')?.body).toEqual({ decision: 'remove', note: 'A child can be seen.' }));
    expect(await screen.findByText('No reported photo is waiting.')).toBeInTheDocument();
  });
});

describe('the booking drawer', () => {
  const PHOTO = (extra = {}) => ({ _id: 'p1', by: 'worker', stage: 'before', status: 'kept', at: '2026-12-22T05:00:00.000Z', width: 640, height: 480, removedAt: null, removedBy: null, removeReason: null, report: null, canSee: false, canDelete: false, canReport: false, ...extra });
  const booking = {
    _id: 'b1', code: 'BK-2026-000001', status: 'accepted', outcome: null, skillId: 'elec_wiring', skillName: 'House wiring', category: 'electrical_solar', preferredDate: '2026-12-22', timeSlot: 'morning', scheduledStart: '2026-12-22T04:00:00Z',
    city: 'Islamabad', area: 'G-9', description: '', worker: { name: 'Bilal Ahmed', workerIdCode: 'DLM-2026-000042' }, customer: { name: 'Sara Khan' }, actions: [], createdAt: '2026-12-20T10:00:00Z', timeline: [], dispute: null, review: null,
    terms: { status: 'none', version: 0, current: null, agreed: null }, termsHistory: [], termsChecks: [], termsActions: [],
    agreement: { version: 1, agreedAt: '2026-12-20T10:00:00.000Z', offeredBy: 'customer', agreedBy: 'worker', sealedAt: '2026-12-20T10:00:01.000Z' }, workPhotos: [PHOTO()], photoActions: {}, record: { entries: 1, photoKeepDays: 180 },
  };
  const record = (photos) => ({
    code: booking.code, booking: { _id: 'b1', status: 'accepted', skillId: 'elec_wiring', skillName: 'House wiring', preferredDate: '2026-12-22' }, startedAt: null, photos, payments: [], receipt: null,
    entries: [{ n: 1, key: 'offer:1', kind: 'offer', eventAt: '2026-12-20T09:00:00.000Z', sealedAt: '2026-12-20T09:00:01.000Z', sealed: true, code: '1111-1111-1111-1111-1111', content: { price: { amount: 2500, unit: 'job', quantity: 1, total: 2500 }, step: { by: 'customer' } } }],
    check: { at: '2026-12-26T10:00:00.000Z', state: 'changed', problems: [{ code: 'offer_differs', n: 1, key: 'offer:1', part: 'price' }], waiting: [], before: [] },
  });
  const show = async (photos) => {
    mockApi(base({
      'GET /admin/bookings': { status: 200, data: { bookings: [booking], page: 1, limit: 25, total: 1 } }, 'GET /admin/bookings/b1': { status: 200, data: { booking } }, 'GET /bookings/b1/record': { status: 200, data: { record: record(photos) } },
    }));
    renderAt('/admin/bookings');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Open booking BK-2026-000001' }));
    const drawer = await screen.findByRole('dialog');
    await within(drawer).findByTestId('record-check');
    return { drawer, user };
  };
  test('the agreement, the steps and the check; a photo the admin may not see is only a line; no link to a page for the two people', async () => {
    const { drawer } = await show([PHOTO()]);
    expect(within(drawer).getByTestId('agreement-card')).toHaveTextContent('Version 1, agreed on 20 December 2026');
    expect(within(drawer).queryByRole('link', { name: 'Open the work record' })).toBeNull();
    expect(within(drawer).getByTestId('record-check')).toHaveTextContent('Something was changed after the seal: the price (step 1).');
    expect(drawer).toHaveTextContent('Price offered by the customer');
    expect(drawer).toHaveTextContent('An admin sees a photo only while a dispute is open or a report waits.');
    expect(within(drawer).queryByRole('button', { name: /^Show the photo/ })).toBeNull();
    expect(drawer).not.toHaveTextContent('Your receipt');
  });
  test('while a dispute is open or a report waits: the photo after one press, with the line that looking is logged', async () => {
    const { drawer, user } = await show([PHOTO({ canSee: true })]);
    expect(drawer).toHaveTextContent('Every look at a photo is written to the audit log.');
    expect(within(drawer).queryByRole('img', { name: /added by/ })).toBeNull();
    await user.click(within(drawer).getByRole('button', { name: /^Show the photo/ }));
    expect(within(drawer).getByRole('img', { name: 'Before the work: photo 1, added by the worker' })).toBeInTheDocument();
  });
});
