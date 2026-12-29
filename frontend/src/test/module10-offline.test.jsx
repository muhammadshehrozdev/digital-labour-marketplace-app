// Module 10: without internet. What is pressed stays in this phone and is sent once; an app that is opened without internet shows the saved jobs.
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { resetConnectivity, retryAll } from '../features/app/connectivity';
import { resetSafetyMetaCache } from '../features/visits/useSafetyMeta';
import { saveJobs, savedJobs } from '../features/visits/savedJobs';
import { QUEUE_MAX, forget, keep, readQueue, sendOrKeep, sendWaiting, setQueueOwner, tidyPhone } from '../features/visits/visitQueue';
import { addDays } from '../features/booking/bookingText';
import { mockApi } from './mockApi';
import { asCustomer, refused } from './module9Fixtures';
import { HERE, TODAY, answer, arrivedWorker, forWorker, noInternet, phonePlace, workerApi } from './module10Fixtures';
import { renderAt } from './renderApp';

const CHECK_IN = 'POST /bookings/b1/check-in';
const press = (name) => userEvent.setup().click(screen.getByRole('button', { name }));
const entry = (extra = {}) => ({ clientId: '11111111-1111-4111-8111-111111111111', bookingId: 'b1', bookingCode: 'BK-2026-000001', kind: 'check-in', pressedAt: new Date(Date.now() - 60000).toISOString(), body: { code: '4071' }, ...extra });
const second = '22222222-2222-4222-8222-222222222222';
const named = (s) => s.name;

beforeEach(() => { window.localStorage.clear(); resetConnectivity(); resetSafetyMetaCache(); phonePlace(); });
afterEach(() => { cleanup(); setQueueOwner(null); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('the queue of this phone', () => {
  test('sent once, in the order of the presses, with both times; then it is gone, with the code and the place', async () => {
    setQueueOwner('w1');
    keep('w1', entry({ body: { noCode: 'other', reading: HERE } }));
    keep('w1', entry({ clientId: second, kind: 'day-end', body: {} }));
    const calls = mockApi({ [CHECK_IN]: answer({}), 'POST /bookings/b1/day-end': answer({}) });
    const [a, b] = await Promise.all([sendWaiting('w1'), sendWaiting('w1')]); // the login and the connection at the same moment
    expect(a).toBe(b);
    expect(calls.map((c) => c.key)).toEqual([CHECK_IN, 'POST /bookings/b1/day-end']);
    expect(calls[0].body).toEqual({ clientId: entry().clientId, noCode: 'other', reading: HERE, pressedAt: expect.any(String), sentAt: expect.any(String) });
    expect(Date.parse(calls[0].body.sentAt)).toBeGreaterThan(Date.parse(calls[0].body.pressedAt));
    expect(Object.keys(window.localStorage)).toEqual([]);
  });
  test('a refusal stays, in words, without the code or the place, until it was read', async () => {
    setQueueOwner('w1');
    keep('w1', entry({ body: { noCode: 'other', reading: HERE } }));
    mockApi({ [CHECK_IN]: refused(409, 'VISIT_BOOKING_CLOSED') });
    expect(await sendWaiting('w1')).toEqual([]);
    expect(readQueue('w1')).toEqual([{ clientId: entry().clientId, bookingId: 'b1', bookingCode: 'BK-2026-000001', kind: 'check-in', pressedAt: expect.any(String), refused: expect.objectContaining({ code: 'VISIT_BOOKING_CLOSED' }) }]);
    expect(JSON.stringify(window.localStorage)).not.toContain('33.68');
    forget('w1', entry().clientId);
    expect(readQueue('w1')).toEqual([]);
  });
  test.each([
    ['the login has ended (401)', refused(401, 'NOT_LOGGED_IN')], ['too many requests (429)', refused(429, 'TOO_MANY_REQUESTS')], ['a fault of the server (500)', refused(500, 'SERVER_ERROR')], ['no connection', noInternet],
  ])('%s: it stays and is tried later, and the next one does not overtake it', async (_n, route) => {
    setQueueOwner('w1');
    keep('w1', entry());
    keep('w1', entry({ clientId: second, kind: 'day-end', body: {} }));
    const calls = mockApi({ [CHECK_IN]: route });
    await sendWaiting('w1');
    expect(readQueue('w1').map((e) => [e.kind, e.refused])).toEqual([['check-in', undefined], ['day-end', undefined]]);
    expect(calls).toHaveLength(1);
  });
  test('another person on the same phone never sends it and never sees it', async () => {
    keep('w1', entry());
    setQueueOwner('w2');
    const calls = mockApi({ [CHECK_IN]: answer({}) });
    await sendWaiting('w1');
    expect(calls).toEqual([]);
    expect(readQueue('w2')).toEqual([]);
    expect(readQueue('w1')).toHaveLength(1);
  });
  test('the person changes while a press is on its way: the refusal for the wrong person deletes nothing', async () => {
    setQueueOwner('w1');
    keep('w1', entry());
    mockApi({ [CHECK_IN]: () => { setQueueOwner('w2'); return refused(404, 'BOOKING_NOT_FOUND'); } });
    await sendWaiting('w1');
    expect(readQueue('w1')[0].refused).toBeUndefined();
  });
  test('more than 72 hours: not sent, and said', async () => {
    setQueueOwner('w1');
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() - 73 * 3600000 });
    keep('w1', entry());
    vi.useRealTimers();
    const calls = mockApi({ [CHECK_IN]: answer({}) });
    await sendWaiting('w1');
    expect(calls).toEqual([]);
    expect(readQueue('w1')[0].refused).toEqual({ key: 'visits.queue.tooOld' });
  });
  test('another person logged in in a second tab: the server answers for the wrong person, and nothing is deleted', async () => {
    setQueueOwner('w1'); // this tab still shows the first person
    for (const answered of [refused(404, 'BOOKING_NOT_FOUND'), refused(403, 'FORBIDDEN')]) {
      keep('w1', entry());
      mockApi({ [CHECK_IN]: answered, 'GET /auth/session': { status: 200, data: { user: { _id: 'w2', role: 'worker' } } } });
      await sendWaiting('w1');
      expect(readQueue('w1')).toEqual([expect.objectContaining({ body: { code: '4071' } })]);
      mockApi({ [CHECK_IN]: answered, 'GET /auth/session': noInternet });
      await sendWaiting('w1');
      expect(readQueue('w1')[0].refused).toBeUndefined();
    }
    mockApi({ [CHECK_IN]: refused(404, 'BOOKING_NOT_FOUND'), 'GET /auth/session': { status: 200, data: { user: { _id: 'w1', role: 'worker' } } } });
    await sendWaiting('w1'); // the right person: then it is an answer
    expect(readQueue('w1')[0].refused).toMatchObject({ code: 'BOOKING_NOT_FOUND' });
  });
  test('the battery was empty and the clock of the phone stood in 2024: the arrival is sent when the clock is right again', async () => {
    setQueueOwner('w1');
    saveJobs('w1', [forWorker()], named); // the last time that this phone was on the website, with a right clock
    const now = Date.now();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2024-01-01T00:05:00Z') });
    keep('w1', entry({ pressedAt: new Date().toISOString() }));
    vi.setSystemTime(now + 3600000);
    tidyPhone();
    const calls = mockApi({ [CHECK_IN]: answer({}) });
    expect(await sendWaiting('w1')).toHaveLength(1);
    expect(calls[0].body).toMatchObject({ code: '4071', pressedAt: '2024-01-01T00:05:00.000Z' }); // the server sees that this time cannot be right
    vi.useRealTimers();
  });
  test('the website is opened after more than 72 hours, by whomever: the code, the place and old saved jobs are deleted from the phone', async () => {
    saveJobs('w1', [forWorker()], named);
    window.localStorage.setItem('dlm.jobs', JSON.stringify({ ...JSON.parse(window.localStorage.getItem('dlm.jobs')), savedAt: Date.now() - 10 * 86400000 }));
    const ago = (hours) => new Date(Date.now() - hours * 3600000).toISOString();
    const place = { noCode: 'other', reading: HERE };
    window.localStorage.setItem('dlm.visits.w1', JSON.stringify([entry({ pressedAt: ago(240), body: place }), entry({ clientId: second, pressedAt: ago(5), body: { code: '5555' } })]));
    window.localStorage.setItem('dlm.visits.w3', '{broken');
    mockApi({}); // a visitor
    renderAt('/emergency');
    await waitFor(() => expect(window.localStorage.getItem('dlm.jobs')).toBeNull());
    expect(window.localStorage.getItem('dlm.visits.w1')).not.toMatch(/33\.68|"reading"/);
    expect(readQueue('w1')).toEqual([expect.objectContaining({ clientId: second, body: { code: '5555' } }), expect.objectContaining({ clientId: entry().clientId, refused: { key: 'visits.queue.tooOld' } })]);
  });
  test('at most 10; a full, blocked or broken storage is said, never a crash', async () => {
    for (let i = 0; i < QUEUE_MAX; i += 1) expect(keep('w1', entry({ clientId: `id-${i}` }))).toBe(true);
    expect(keep('w1', entry({ clientId: 'one-more' }))).toBe(false);
    window.localStorage.setItem('dlm.visits.w3', '{broken');
    expect(readQueue('w3')).toEqual([]);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    expect(keep('w4', entry())).toBe(false);
    mockApi({ [CHECK_IN]: noInternet });
    expect(await sendOrKeep('w4', entry())).toEqual({ kept: false });
  });
  test('with a connection a press goes straight to the server; a refusal is thrown, not kept', async () => {
    const calls = mockApi({ [CHECK_IN]: refused(400, 'CODE_WRONG') });
    await expect(sendOrKeep('w1', entry())).rejects.toMatchObject({ response: { status: 400 } });
    expect(calls[0].body).toEqual({ clientId: entry().clientId, code: '4071' });
    expect(readQueue('w1')).toEqual([]);
  });
});

describe('on the screen', () => {
  test('no internet while pressing: the page says so; back online it is sent once and the booking is asked again', async () => {
    let online = false;
    let after = false;
    const calls = mockApi(workerApi(forWorker(), {
      'GET /bookings/b1': () => answer(after ? arrivedWorker() : forWorker()),
      [CHECK_IN]: (config) => { if (!online) return noInternet(config); after = true; return answer(arrivedWorker(), { proof: 'code' }); },
    }));
    renderAt('/worker/jobs/b1/arrive');
    await userEvent.setup().type(await screen.findByRole('textbox', { name: 'Code of the customer' }), '4071');
    await press('Next');
    expect(await screen.findByRole('heading', { name: 'No internet. Your arrival is saved in this phone and will be sent when the internet is back.' })).toBeInTheDocument();
    expect(within(screen.getByTestId('visit-queue')).getByText(/Waiting in this phone: arrival of/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getAllByRole('link', { name: 'Back to the booking' }).at(-1));
    await screen.findByTestId('worker-visit');
    online = true;
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(await screen.findByText(/Your arrival of .* was sent\./)).toBeInTheDocument();
    expect(await screen.findByText('Confirmed with the customer\'s code')).toBeInTheDocument();
    expect(screen.queryByTestId('visit-queue')).toBeNull();
    const bodies = calls.filter((c) => c.key === CHECK_IN).map((c) => c.body);
    expect(new Set(bodies.map((b) => b.clientId)).size).toBe(1); // the same press, whatever got through
    expect(bodies.at(-1)).toMatchObject({ code: '4071', pressedAt: expect.any(String), sentAt: expect.any(String) });
  });
  test('the phone cannot keep it: said clearly', async () => {
    mockApi(workerApi(forWorker(), { [CHECK_IN]: noInternet }));
    renderAt('/worker/jobs/b1/arrive');
    await userEvent.setup().type(await screen.findByRole('textbox', { name: 'Code of the customer' }), '4071');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError'); });
    await press('Next');
    expect(await screen.findByRole('heading', { name: /this phone cannot keep it for later/ })).toBeInTheDocument();
  });
  test('the app opens and something waits: it is sent; a refusal (the booking was cancelled) is shown until it was read', async () => {
    keep('w1', entry());
    const calls = mockApi(workerApi(forWorker({ status: 'cancelled', visitActions: [] }), { [CHECK_IN]: refused(409, 'VISIT_BOOKING_CLOSED') }));
    renderAt('/emergency');
    const box = await screen.findByTestId('visit-queue');
    expect(await within(box).findByText(/Your arrival of .* \(booking BK-2026-000001\) could not be saved\./)).toBeInTheDocument();
    expect(box).toHaveTextContent('This booking is not open any more, so this cannot be saved.');
    expect(calls.filter((c) => c.key === CHECK_IN)).toHaveLength(1);
    await press('I have read it');
    await waitFor(() => expect(screen.queryByTestId('visit-queue')).toBeNull());
  });
});

describe('opened without internet', () => {
  const phone = () => saveJobs('w1', [
    forWorker({ worker: { name: 'Bilal Ahmed' }, customer: { name: 'Sara K.' }, contact: { customer: { phone: '03001234567' } } }),
    forWorker({ _id: 'b2', preferredDate: addDays(TODAY, 2) }), forWorker({ _id: 'b3', preferredDate: addDays(TODAY, 3) }), { ...forWorker({ _id: 'b4' }), visit: null }, forWorker({ _id: 'b5', status: 'requested' }),
  ], named);

  test('what is kept: jobs up to the day after tomorrow, no name, no phone number, no code', () => {
    phone();
    const { userId, jobs } = savedJobs();
    expect(userId).toBe('w1');
    expect(jobs.map((j) => j._id)).toEqual(['b1', 'b2']);
    expect(Object.keys(jobs[0]).sort()).toEqual(['_id', 'area', 'category', 'city', 'code', 'lastDay', 'preferredDate', 'skill', 'timeSlot']);
    expect(JSON.stringify(window.localStorage)).not.toMatch(/Bilal|Sara|0300/);
  });
  test('the lists of the worker keep them; an empty list deletes them', async () => {
    const list = (bookings) => ({ 'GET /bookings/mine': { status: 200, data: { bookings, total: bookings.length, page: 1, limit: 50, counts: { requested: 0, accepted: bookings.length } } } });
    mockApi(workerApi(forWorker(), list([{ ...forWorker(), visit: { needsCheckIn: true, lastDay: null } }])));
    renderAt('/worker/jobs');
    await waitFor(() => expect(savedJobs()?.jobs).toHaveLength(1));
    cleanup();
    mockApi(workerApi(forWorker(), list([])));
    renderAt('/worker/jobs');
    await waitFor(() => expect(savedJobs()).toBeNull());
  });

  test.each(['/', '/worker', '/login'])('%s: the saved jobs with "I have arrived"; everything goes into the phone; the internet comes back', async (path) => {
    phone();
    let online = false;
    const routes = workerApi(forWorker(), { [CHECK_IN]: answer(arrivedWorker(), { proof: 'code' }) });
    const session = routes['GET /auth/me'].data;
    const calls = mockApi({ ...routes, 'GET /auth/session': (config) => (online ? { status: 200, data: { user: session } } : noInternet(config)) });
    renderAt(path);
    const page = await screen.findByTestId('offline-page');
    expect(within(page).getByRole('heading', { name: 'No internet' })).toBeInTheDocument();
    expect(within(page).getAllByTestId('saved-job')).toHaveLength(2);
    expect(within(page).getByRole('link', { name: 'Emergency' })).toBeInTheDocument();
    await userEvent.setup().click(within(page).getAllByRole('button', { name: 'I have arrived' })[0]);
    await userEvent.setup().type(await screen.findByRole('textbox', { name: 'Code of the customer' }), '4071');
    await press('Next');
    await screen.findByRole('heading', { name: /Your arrival is saved in this phone/ });
    expect(calls.filter((c) => c.key === CHECK_IN)).toEqual([]);
    await press('Your jobs of these days');
    const job = screen.getAllByTestId('saved-job')[0];
    expect(within(job).queryByRole('button', { name: 'I have arrived' })).toBeNull();
    expect(within(job).getByRole('button', { name: 'Finished for today' })).toBeInTheDocument();
    online = true;
    await act(async () => retryAll());
    await waitFor(() => expect(calls.filter((c) => c.key === CHECK_IN)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId('offline-page')).toBeNull());
    expect(readQueue('w1')).toEqual([]);
  });
  test.each(['/', '/worker'])('%s: the login ended in the meantime: the page says that the arrival still waits, with the way to log in', async (path) => {
    phone();
    keep('w1', entry());
    let online = false;
    const calls = mockApi({ 'GET /auth/session': (config) => (online ? { status: 200, data: { user: null } } : noInternet(config)), [CHECK_IN]: answer({}) });
    renderAt(path);
    await screen.findByTestId('offline-page');
    expect(screen.queryByTestId('queue-login')).toBeNull();
    online = true;
    await act(async () => retryAll());
    const box = await screen.findByTestId('queue-login');
    expect(box).toHaveTextContent('Something is still waiting in this phone. It will be sent when you log in here again.');
    expect(within(box).getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login');
    expect(calls.filter((c) => c.key === CHECK_IN)).toEqual([]);
  });
  test('no saved jobs: the login page, as before; with a connection nothing changes', async () => {
    mockApi({ 'GET /auth/session': noInternet });
    renderAt('/worker');
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    cleanup();
    phone();
    mockApi({ 'GET /auth/session': { status: 200, data: { user: null } } });
    renderAt('/worker');
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(screen.queryByTestId('offline-page')).toBeNull();
  });
  test('another person logs in on this phone: the saved jobs of the first one are deleted', async () => {
    phone();
    mockApi(asCustomer());
    renderAt('/emergency');
    await waitFor(() => expect(savedJobs()).toBeNull());
  });
  test('Log out deletes the saved jobs, and says it when something still waits', async () => {
    phone();
    keep('w1', entry());
    mockApi(workerApi(forWorker(), { [CHECK_IN]: noInternet, 'POST /auth/logout': { status: 200, data: {} } }));
    renderAt('/emergency');
    await userEvent.setup().click(await screen.findByRole('button', { name: /Account menu/ }));
    await press('Log out');
    expect(await screen.findByText('Something is still waiting in this phone. It will be sent when you log in here again.')).toBeInTheDocument();
    expect(savedJobs()).toBeNull();
    expect(readQueue('w1')).toHaveLength(1);
  });
});
