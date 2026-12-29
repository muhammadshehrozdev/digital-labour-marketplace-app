// Module 10: the admin side: the safety reports and the card "Arrival and safety" in the booking window and next to a case.
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { mockApi, me } from './mockApi';
import { CASES_META, personCase } from './module9Fixtures';
import { TODAY, at, dayRow, forWorker } from './module10Fixtures';
import { renderAt } from './renderApp';

const WRITER = '64b000000000000000000001';
const report = (extra = {}) => ({ user: WRITER,
  _id: 'r1', code: 'SR-2026-000001', kind: 'injury', text: 'He fell from the ladder', at: at(TODAY, '10:00'), status: 'open', closedAt: null, reply: null, role: 'worker', seenAt: null, booking: { _id: 'b1', code: 'BK-2026-000001' },
  work: { skillId: 'elec_wiring', skillName: 'House wiring', city: 'Islamabad', area: 'G-9' }, worker: { name: 'Bilal Ahmed', workerIdCode: 'DLM-2026-000077' }, customer: { name: 'Sara Khan' }, ...extra,
});
const list = (reports, open = 1) => ({ status: 200, data: { reports, open, page: 1, limit: 25, total: reports.length } });
const adminApi = (extra) => ({ 'GET /auth/me': me('admin', { _id: 'a1' }), ...extra });
const user = () => userEvent.setup();
beforeEach(() => window.localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('/admin/safety', () => {
  test('from a report straight to the account with the phone number', async () => {
    mockApi(adminApi({
      'GET /admin/users': { status: 200, data: { users: [], page: 1, limit: 25, total: 0 } },
      [`GET /admin/users/${WRITER}`]: { status: 200, data: { user: { _id: WRITER, name: 'Bilal Ahmed', email: 'b@example.com', phone: '03001234567', role: 'worker', status: 'active', createdAt: new Date().toISOString() }, worker: null, customer: null, activity: [] } },
    }));
    renderAt(`/admin/users?user=${WRITER}`);
    expect(await screen.findByText('03001234567')).toBeInTheDocument();
    cleanup();
    const calls = mockApi(adminApi({ 'GET /admin/users': { status: 200, data: { users: [], page: 1, limit: 25, total: 0 } } }));
    renderAt('/admin/users?user=../x');
    await waitFor(() => expect(calls.some((c) => c.key === 'GET /admin/users')).toBe(true));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  test('who, what and where; "hurt" is marked; "I have read it"; the number stands in the menu', async () => {
    let status = 'open';
    const calls = mockApi(adminApi({
      'GET /admin/safety-reports': () => list([report({ status }), report({ _id: 'r2', code: 'SR-2026-000002', kind: 'other', text: '', role: 'customer', status: 'seen' })], status === 'open' ? 1 : 0),
      'PATCH /admin/safety-reports/r1': () => { status = 'seen'; return { status: 200, data: { report: report({ status }), open: 0 } }; },
    }));
    renderAt('/admin/safety');
    const [first, second] = await screen.findAllByTestId('safety-report');
    expect(first).toHaveTextContent(/Someone is hurt.*SR-2026-000001.*Not read yet.*He fell from the ladder.*Read first.*From the worker, Bilal Ahmed · The other person: the customer, Sara Khan.*House wiring · G-9, Islamabad/);
    expect(second).toHaveTextContent(/No words were written\..*From the customer, Sara Khan · The other person: the worker, Bilal Ahmed/);
    expect(second).not.toHaveTextContent('Read first');
    expect(within(first).getByRole('link', { name: 'Open the booking BK-2026-000001' })).toHaveAttribute('href', '/admin/bookings?q=BK-2026-000001');
    expect(within(first).getByRole('link', { name: 'Phone number: open the account of Bilal Ahmed' })).toHaveAttribute('href', `/admin/users?user=${WRITER}`);
    expect(await screen.findByTestId('reports-count')).toHaveTextContent('1Not read yet: 1');
    await user().click(within(first).getByRole('button', { name: 'I have read it' }));
    expect(await screen.findByText('Marked as read.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'PATCH /admin/safety-reports/r1').body).toEqual({ status: 'seen' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'I have read it' })).toBeNull());
  });
  test('closing needs a short answer; the note is optional; somebody else was faster: said', async () => {
    let n = 0;
    const calls = mockApi(adminApi({
      'GET /admin/safety-reports': list([report()]),
      'PATCH /admin/safety-reports/r1': () => ((n += 1) === 1 ? { status: 409, data: { code: 'SAFETY_REPORT_CHANGED', message: 'x' } } : { status: 200, data: { report: report({ status: 'closed' }), open: 0 } }),
    }));
    renderAt('/admin/safety');
    await user().click(await screen.findByRole('button', { name: 'Answer and close' }));
    const dialog = await screen.findByRole('dialog', { name: 'Answer and close SR-2026-000001' });
    const save = within(dialog).getByRole('button', { name: 'Answer and close' });
    await user().click(save);
    expect(await within(dialog).findByText('Choose a short answer.')).toBeInTheDocument();
    await user().click(within(dialog).getByRole('radio', { name: 'We have contacted the person' }));
    await user().type(within(dialog).getByRole('textbox', { name: 'Note to the person' }), 'We called.');
    await user().click(save);
    expect(await within(dialog).findByText('This message was already answered. Please reload the page.')).toBeInTheDocument();
    await user().click(save);
    expect(await screen.findByText('Closed. The person was told.')).toBeInTheDocument();
    expect(calls.filter((c) => c.key === 'PATCH /admin/safety-reports/r1').at(-1).body).toEqual({ status: 'closed', reply: { code: 'contacted', note: 'We called.' } });
  });
  test('the filter asks the server; nothing there is said', async () => {
    const calls = mockApi(adminApi({ 'GET /admin/safety-reports': list([], 0) }));
    renderAt('/admin/safety');
    expect(await screen.findByRole('heading', { name: 'No reports here' })).toBeInTheDocument();
    await user().selectOptions(screen.getByRole('combobox', { name: 'Show' }), 'closed');
    await waitFor(() => expect(calls.some((c) => c.key === 'GET /admin/safety-reports' && c.params.status === 'closed')).toBe(true));
  });
});

describe('the card "Arrival and safety"', () => {
  const adminDay = (extra = {}) => ({ ...dayRow(), place: null, placeAt: null, noCode: null, provenBy: 'code', customerSays: null, checklist: null, ...extra });
  const adminBooking = (extra = {}) => ({
    ...forWorker(), visitActions: undefined, visitRecord: { state: 'sealed', entries: 3, problems: [] },
    visit: {
      needsCheckIn: false, lastDay: TODAY, wrongTries: 2, codeShownAt: at(TODAY, '08:50'), placeSavedAt: at(TODAY, '08:40'), placeDeletedAt: at(TODAY, '18:00'),
      days: [adminDay({ proof: 'customer', provenAt: at(TODAY, '09:30'), place: 'far', noCode: 'phone_off', customerSays: { here: true, at: at(TODAY, '09:30'), noAt: at(TODAY, '09:10') }, checklist: { at: at(TODAY, '09:08'), answers: [{ item: 'power_off', answer: 'not_possible' }, { item: 'ladder', answer: 'done' }] } })],
    },
    safetyReports: [report()], ...extra,
  });
  const page = (kind, b = adminBooking()) => adminApi({
    'GET /meta/cases': { status: 200, data: CASES_META },
    'GET /admin/cases/c1': { status: 200, data: {
      case: { ...personCase({ kind }), version: 1, people: { worker: { name: 'Bilal Ahmed', workerIdCode: 'DLM-2026-000077' }, customer: { name: 'Sara Khan' } }, mustAct: 'worker', unfinished: false, first: {}, booking: { _id: 'b1', code: 'BK-2026-000001', skillId: 'elec_wiring', skillName: 'House wiring', preferredDate: TODAY, status: 'accepted' } },
      sheet: { claims: [], takenOut: [], summary: [], missing: [], suggested: [], known: [] }, earlier: { customer: { total: 0, kinds: {} }, worker: { total: 0, kinds: {} } }, record: { state: 'sealed' }, caseRecord: { state: 'sealed' },
    } },
    'GET /admin/bookings/b1': { status: 200, data: { booking: b } }, 'GET /bookings/b1/record': { status: 404, data: { code: 'BOOKING_NOT_FOUND', message: 'x' } },
  });

  test('next to the case: how the arrival is known, what that can and cannot say, the code, the place, the list and the reports; no place in numbers', async () => {
    mockApi(page('quality'));
    renderAt('/admin/cases/c1');
    const card = await screen.findByTestId('admin-visit');
    expect(card).toHaveTextContent(/Only the right code or a "Yes" of the customer confirms an arrival\..*Something that is missing is held against nobody\./);
    expect(card).toHaveTextContent('The record of the arrivals is in order.');
    expect(card).toHaveTextContent(/Confirmed by the customer.*far from the saved place\. The saved place can be wrong\..*Confirmed at .*9:30.*the customer's phone was not working.*first said at 9:10.*not possible: The main power is off/);
    expect(card).toHaveTextContent(/opened the page with the present code on .*8:50.*Wrong codes since the last right or new one: 2.*saved the place of work on .*8:40.*deleted on .*6:00/);
    expect(card).toHaveTextContent(/Someone is hurt.*He fell from the ladder.*From the worker, Bilal Ahmed/);
    expect(card.textContent).not.toMatch(/latitude|longitude|\d{2}\.\d{3,}/);
  });
  test('when the question is whether the worker came, it stands directly under the claim table', async () => {
    mockApi(page('no_show_contested'));
    renderAt('/admin/cases/c1');
    const card = await screen.findByTestId('admin-visit');
    expect(screen.getAllByTestId('admin-visit')).toHaveLength(1);
    expect(card.compareDocumentPosition(document.getElementById('missing-title')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  test.each([['changed', 'Something in the record of the arrivals was changed after it was sealed.'], ['incomplete', 'A step of the arrivals has no seal.']])('a record that is "%s" is a red message', async (state, text) => {
    mockApi(page('quality', adminBooking({ visitRecord: { state, entries: 1, problems: [] } })));
    renderAt('/admin/cases/c1');
    const card = await screen.findByTestId('admin-visit');
    expect(within(card).getByRole('alert')).toHaveTextContent(text);
  });
  test('an old booking: no card; with a report: one line that says why there is no arrival', async () => {
    mockApi(page('quality', adminBooking({ visit: null, visitRecord: null, safetyReports: [] })));
    renderAt('/admin/cases/c1');
    await screen.findByRole('link', { name: 'Open the booking' }); // this line comes with the booking
    expect(screen.queryByTestId('admin-visit')).toBeNull();
    cleanup();
    mockApi(page('quality', adminBooking({ visit: null, visitRecord: null })));
    renderAt('/admin/cases/c1');
    expect(await screen.findByText('This booking is from before the arrival was added.')).toBeInTheDocument();
  });
});
