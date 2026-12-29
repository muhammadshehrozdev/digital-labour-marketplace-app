// Module 10: the arrival on the screens of the worker and of the customer. The server is a table of synthetic answers.
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { resetSafetyMetaCache } from '../features/visits/useSafetyMeta';
import { resetConnectivity } from '../features/app/connectivity';
import { mockApi } from './mockApi';
import { refused } from './module9Fixtures';
import { HERE, TODAY, YESTERDAY, answer, arrivedWorker, asked, at, customerApi, customerDay, forCustomer, forWorker, phonePlace, workerApi, workerDay } from './module10Fixtures';
import { currentSearch, pathname, renderAt } from './renderApp';

const press = (name) => userEvent.setup().click(screen.getByRole('button', { name }));
const choose = (name) => userEvent.setup().click(screen.getByRole('radio', { name }));
const sent = (calls, key) => calls.filter((c) => c.key === key).map((c) => c.body);
const CHECK_IN = 'POST /bookings/b1/check-in';

beforeEach(() => { window.localStorage.clear(); resetConnectivity(); resetSafetyMetaCache(); phonePlace(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('the booking page of the worker', () => {
  test('before the arrival: one big button, one line that says why "Work done" is not there, and Emergency', async () => {
    mockApi(workerApi(forWorker()));
    renderAt('/worker/jobs/b1');
    expect(await screen.findByRole('link', { name: 'I have arrived' })).toHaveAttribute('href', '/worker/jobs/b1/arrive');
    expect(screen.getByText('"Work done" appears after you have pressed "I have arrived".')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Work done' })).toBeNull();
    expect(within(screen.getByTestId('safety-card')).getByRole('link', { name: 'Emergency' })).toHaveAttribute('href', '/emergency');
    expect(within(screen.getByTestId('safety-card')).getByRole('link', { name: 'Tell the admin' })).toHaveAttribute('href', '/worker/jobs/b1/tell-admin');
  });

  test('the customer has pressed "Work done" already: nothing asks for an arrival that is not possible any more', async () => {
    mockApi(workerApi(forWorker({ customerConfirmedAt: new Date().toISOString(), visitActions: ['report'], actions: ['confirm_done'] })));
    renderAt('/worker/jobs/b1');
    expect(await screen.findByRole('button', { name: 'Work done' })).toBeInTheDocument();
    expect(screen.queryByText(/appears after you have pressed/)).toBeNull();
    expect(screen.queryByTestId('worker-visit')).toBeNull();
  });
  test('an open day: since when, "Finished for today" (asked once) and "Work done"; then the hours, as information only', async () => {
    const calls = mockApi(workerApi(arrivedWorker(), {
      'POST /bookings/b1/day-end': answer(arrivedWorker({ open: false, end: { at: at(TODAY, '17:20'), pressedAt: at(TODAY, '17:20'), late: false, how: 'worker' } }, { visitActions: ['report'] })),
    }));
    renderAt('/worker/jobs/b1');
    expect(await screen.findByText(/At work since 9:05/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Work done' })).toBeInTheDocument();
    expect(screen.getByText('Confirmed with the customer\'s code')).toBeInTheDocument();
    await press('Finished for today');
    const dialog = await screen.findByRole('dialog', { name: 'Finished for today' });
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Finished for today' }));
    expect(await screen.findByText('At work: 8 h 15 min')).toBeInTheDocument();
    expect(screen.getByText('The hours are only information. They change neither the price nor the payment.')).toBeInTheDocument();
    const [body] = sent(calls, 'POST /bookings/b1/day-end');
    expect(body).toEqual({ clientId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
  });

  test('a day without an end says "not known"; a late one shows both times; an unproven one can still get its code', async () => {
    mockApi(workerApi(forWorker({
      visit: { needsCheckIn: false, lastDay: TODAY, days: [workerDay({ day: YESTERDAY, pressedAt: at(YESTERDAY, '08:00'), at: at(YESTERDAY, '11:30'), late: true, proof: 'customer', open: false }), workerDay({ proof: 'word', provenAt: null, place: 'far' })] },
      visitActions: ['add_code', 'end_day', 'checklist', 'report'], actions: ['confirm_done'],
    })));
    renderAt('/worker/jobs/b1');
    const [today, before] = await screen.findAllByTestId('visit-day'); // the newest first
    expect(before).toHaveTextContent(/Finished: not known.*At work: not known.*Confirmed by the customer.*Sent later\. Pressed at .*8:00.*received at .*11:30/);
    expect(today).toHaveTextContent('Not confirmed. The worker says so.');
    expect(today).toHaveTextContent('seemed to be far from the saved place. The saved place can be wrong.');
    expect(screen.getByRole('link', { name: 'Write the code now' })).toHaveAttribute('href', '/worker/jobs/b1/arrive');
  });

  test('a booking from before the arrival was added looks as it did', async () => {
    mockApi(workerApi(forWorker({ actions: ['confirm_done'], visitActions: ['report'] }), { 'GET /bookings/b1': { status: 200, data: { booking: { ...forWorker({ actions: ['confirm_done'], visitActions: ['report'] }), visit: null } } } }));
    renderAt('/worker/jobs/b1');
    expect(await screen.findByRole('button', { name: 'Work done' })).toBeInTheDocument();
    expect(screen.queryByTestId('worker-visit')).toBeNull();
  });

  test('an old open page: "Work done" is refused, and the arrive page opens', async () => {
    mockApi(workerApi(forWorker({ actions: ['confirm_done'] }), { 'POST /bookings/b1/confirm-done': refused(400, 'CHECK_IN_REQUIRED') }));
    renderAt('/worker/jobs/b1');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Work done' }));
    await userEvent.setup().click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Work done' }));
    await waitFor(() => expect(pathname()).toBe('/worker/jobs/b1/arrive'));
    expect(await screen.findByText('First press "I have arrived". Then you can press "Work done".')).toBeInTheDocument();
  });

  test('My jobs has the same big button on the card, and Emergency', async () => {
    mockApi(workerApi(forWorker(), { 'GET /bookings/mine': { status: 200, data: { bookings: [{ ...forWorker(), visit: { needsCheckIn: true, lastDay: null } }], total: 1, page: 1, limit: 50, counts: { requested: 0, accepted: 1 } } } }));
    renderAt('/worker/jobs');
    const card = await screen.findByTestId('worker-visit');
    expect(within(card).getByRole('link', { name: 'I have arrived' })).toBeInTheDocument();
    expect(within(screen.getByTestId('booking-card')).getByRole('link', { name: 'Emergency' })).toBeInTheDocument();
  });
});

describe('/worker/jobs/:id/arrive', () => {
  test('with the code: digits typed on an Urdu keyboard; a wrong one is said, the right one confirms; then the safety list', async () => {
    let n = 0;
    const calls = mockApi(workerApi(forWorker(), {
      [CHECK_IN]: () => ((n += 1) === 1 ? { status: 400, data: { code: 'CODE_WRONG', params: { n: 4 }, message: 'x' } } : answer(arrivedWorker({}, { visitActions: ['add_place', 'end_day', 'checklist', 'report'] }), { proof: 'code' })),
      'POST /bookings/b1/checklist': answer(arrivedWorker()),
    }));
    renderAt('/worker/jobs/b1/arrive');
    const field = await screen.findByRole('textbox', { name: 'Code of the customer' });
    expect(field).toHaveAttribute('inputmode', 'numeric');
    await press('Next');
    expect(await screen.findByText('The code has exactly 4 digits.')).toBeInTheDocument();
    expect(sent(calls, CHECK_IN)).toEqual([]);
    await userEvent.setup().type(field, '۱۲ab۳۴۵');
    expect(field).toHaveValue('1234');
    await press('Next');
    expect(await screen.findByText('This code is not right. You can try 4 more times.')).toBeInTheDocument();
    await userEvent.setup().clear(field);
    await userEvent.setup().type(field, '4071');
    await press('Next');
    expect(await screen.findByRole('heading', { name: 'Your arrival is confirmed.' })).toHaveFocus();
    const bodies = sent(calls, CHECK_IN);
    expect(bodies.map((b) => b.code)).toEqual(['1234', '4071']);
    expect(bodies[0].clientId).toBe(bodies[1].clientId);
    expect(Object.keys(bodies[1]).sort()).toEqual(['clientId', 'code']); // no place is read or sent
    expect(asked).toEqual([]);
    await press('Before you start');
    expect(await screen.findByRole('heading', { name: /The main power is off/ })).toHaveFocus();
    await choose('Done');
    await press('Next');
    expect(await screen.findByRole('heading', { name: /The ladder stands firmly/ })).toBeInTheDocument();
    await choose('Not possible here'); // not an important one: no stop
    await press('Next');
    expect(await screen.findByRole('heading', { name: 'Good. Work safely.' })).toBeInTheDocument();
    expect(sent(calls, 'POST /bookings/b1/checklist')).toEqual([{ answers: [{ item: 'power_off', answer: 'done' }, { item: 'ladder', answer: 'not_possible' }] }]);
    expect(screen.getAllByRole('link', { name: 'Back to the booking' }).at(-1)).toHaveAttribute('href', '/worker/jobs/b1');
  });

  // [name, what the phone says, body, sentence]
  const toPlace = async () => {
    await userEvent.setup().click(await screen.findByRole('button', { name: 'I cannot get the code' }));
    await press('Next');
    expect(await screen.findByText('Choose why you cannot get the code.')).toBeInTheDocument();
    await choose('Nobody is at home');
    await press('Next');
    expect(await screen.findByRole('heading', { name: 'May we look once where this phone is?' })).toHaveFocus();
    expect(screen.getByText(/keep only: near, far or cannot tell\. We do not follow you\./)).toBeInTheDocument();
    expect(asked).toEqual([]); // the browser is asked only after "Yes"
  };
  test.each([
    ['near', [HERE], { reading: HERE }, 'near', 'Saved. This phone is near the place of work.'],
    ['far, always with "the saved place can be wrong"', [HERE], { reading: HERE }, 'far', 'Saved. This phone seems to be far from the saved place. The saved place can be wrong.'],
    ['very inaccurate', [{ ...HERE, radius: 90000 }], { reading: { ...HERE, radius: 90000 } }, 'unclear', 'Saved. We cannot tell from this phone whether it is near.'],
    ['the exact way fails, the simple one works', [3, HERE], { reading: HERE }, 'no_saved_place', 'Saved. The customer has not saved the place of work, so nothing was compared.'],
    ['denied', [1], { readingProblem: 'denied' }, 'no_reading', 'Saved, as you said it.'],
    ['failed twice', [2, 3], { readingProblem: 'failed' }, 'no_reading', 'Saved, as you said it.'],
    ['a phone without location', [], { readingProblem: 'failed' }, 'no_reading', 'Saved, as you said it.'],
  ])('without a code, %s', async (_name, says, extra, place, sentence) => {
    phonePlace(...says);
    const calls = mockApi(workerApi(forWorker(), { [CHECK_IN]: answer(arrivedWorker({ proof: 'word' }), { proof: place === 'near' ? 'place' : 'word', place }) }));
    renderAt('/worker/jobs/b1/arrive');
    await toPlace();
    await choose(/Yes, look once/);
    await press('Next');
    expect(await screen.findByRole('heading', { name: sentence })).toHaveFocus();
    expect(sent(calls, CHECK_IN)).toEqual([{ clientId: expect.any(String), noCode: 'nobody_home', ...extra }]);
    expect(screen.getByText('The customer is now asked whether you are there. You can start your work.')).toBeInTheDocument();
    if (asked.length > 0) expect(asked[0]).toEqual({ enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
    if (extra.readingProblem === 'denied') { expect(asked).toHaveLength(1); expect(screen.getByText('The phone does not allow us to look. That is all right.')).toBeInTheDocument(); }
    if (says.length === 2) expect(asked[1].enableHighAccuracy).toBe(false);
    expect(document.body.textContent).not.toMatch(/33\.68|73\.04/); // a place is never on the screen
  });
  test('without a code and without the place: "No" is as good; the browser is not asked', async () => {
    phonePlace(HERE);
    const calls = mockApi(workerApi(forWorker(), { [CHECK_IN]: answer(arrivedWorker({ proof: 'word' }), { proof: 'word' }) }));
    renderAt('/worker/jobs/b1/arrive');
    await toPlace();
    await press('Next');
    expect(await screen.findByText('Choose one card first.')).toBeInTheDocument();
    await choose(/No, go on without it/);
    await press('Next');
    await screen.findByRole('heading', { name: 'Saved, as you said it.' });
    expect(sent(calls, CHECK_IN)[0]).toMatchObject({ noCode: 'nobody_home', readingProblem: 'skipped' });
    expect(asked).toEqual([]);
  });
  test('a phone that thinks for ever: "No, go on without it" is there while it looks', async () => {
    phonePlace('never');
    const calls = mockApi(workerApi(forWorker(), { [CHECK_IN]: answer(arrivedWorker({ proof: 'word' }), { proof: 'word' }) }));
    renderAt('/worker/jobs/b1/arrive');
    await toPlace();
    await choose(/Yes, look once/);
    await press('Next');
    expect(await screen.findByText(/Looking once where this phone is/)).toBeInTheDocument();
    await press('No, go on without it');
    await screen.findByRole('heading', { name: 'Saved, as you said it.' });
    expect(sent(calls, CHECK_IN)).toHaveLength(1);
  });

  test('after a right code: "Add this phone\'s place too" is extra and sends only the place', async () => {
    phonePlace(HERE);
    let n = 0;
    const withPlace = arrivedWorker({}, { visitActions: ['add_place', 'end_day', 'checklist', 'report'] });
    const calls = mockApi(workerApi(forWorker(), { [CHECK_IN]: () => ((n += 1) === 1 ? answer(withPlace, { proof: 'code' }) : answer(arrivedWorker({ place: 'near' }), { proof: 'code', place: 'near' })) }));
    renderAt('/worker/jobs/b1/arrive');
    await userEvent.setup().type(await screen.findByRole('textbox', { name: 'Code of the customer' }), '4071');
    await press('Next');
    await userEvent.setup().click(await screen.findByRole('button', { name: "Add this phone's place too" }));
    expect(await screen.findByText('This phone was near the saved place.')).toBeInTheDocument();
    expect(sent(calls, CHECK_IN)[1]).toEqual({ clientId: expect.any(String), reading: HERE });
    expect(screen.queryByRole('button', { name: "Add this phone's place too" })).toBeNull();
  });

  test('five wrong codes: he is not locked out; "I cannot get the code" is still there', async () => {
    mockApi(workerApi(forWorker(), { [CHECK_IN]: refused(409, 'CODE_LOCKED') }));
    renderAt('/worker/jobs/b1/arrive');
    await userEvent.setup().type(await screen.findByRole('textbox', { name: 'Code of the customer' }), '1111');
    await press('Next');
    expect(await screen.findByText(/Too many wrong codes\. The customer can make a new code\. You can also go on without it\./)).toBeInTheDocument();
    await press('I cannot get the code');
    expect(await screen.findByRole('heading', { name: 'Why can you not get the code?' })).toBeInTheDocument();
  });

  test('the code for an arrival that is saved already: no second question about why', async () => {
    mockApi(workerApi(arrivedWorker({ proof: 'word' }, { visitActions: ['add_code', 'end_day', 'report'] })));
    renderAt('/worker/jobs/b1/arrive');
    await screen.findByRole('textbox', { name: 'Code of the customer' });
    expect(screen.queryByRole('button', { name: 'I cannot get the code' })).toBeNull();
  });
  test('nothing to press now: the page says so, with the way back', async () => {
    mockApi(workerApi(arrivedWorker()));
    renderAt('/worker/jobs/b1/arrive');
    expect(await screen.findByText('There is nothing to press here now. Look at the page of the booking.')).toBeInTheDocument();
  });
});

describe('the safety list', () => {
  const open = async (extra = {}) => {
    const calls = mockApi(workerApi(arrivedWorker(), { 'POST /bookings/b1/checklist': answer(arrivedWorker()), ...extra }));
    renderAt('/worker/jobs/b1/arrive?list=1');
    await screen.findByRole('heading', { name: /The main power is off/ });
    return calls;
  };
  test('an important thing is not possible: a red "Stop", and the admin can be told (what was answered is sent first)', async () => {
    const calls = await open();
    await press('Next');
    expect(await screen.findByText('Choose one card first.')).toBeInTheDocument();
    await choose('Not possible here');
    await press('Next');
    const stop = await screen.findByTestId('safety-stop');
    expect(within(stop).getByRole('heading', { name: 'Stop. Do not start yet.' })).toHaveFocus();
    expect(stop).toHaveTextContent('The main power is off, and nobody can switch it on again.');
    await press('Tell the admin: the place is dangerous');
    await waitFor(() => expect(pathname() + currentSearch()).toBe('/worker/jobs/b1/tell-admin?kind=danger'));
    expect(sent(calls, 'POST /bookings/b1/checklist')).toEqual([{ answers: [{ item: 'power_off', answer: 'not_possible' }] }]);
  });
  test('"It is safe now, go on" counts as done; a list that cannot be saved never stops the work', async () => {
    const calls = await open({ 'POST /bookings/b1/checklist': { status: 500, data: { code: 'SERVER_ERROR', message: 'x' } } });
    await choose('Not possible here');
    await press('Next');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'It is safe now, go on' }));
    await screen.findByRole('heading', { name: /The ladder stands firmly/ });
    await choose('Done');
    await press('Next');
    expect(await screen.findByText('The answers could not be saved. You can start your work.')).toBeInTheDocument();
    expect(sent(calls, 'POST /bookings/b1/checklist')[0].answers[0]).toEqual({ item: 'power_off', answer: 'done' });
  });
  test('"Skip the list" is on the first screen and sends nothing', async () => {
    const calls = await open();
    await press('Skip the list');
    expect(await screen.findByRole('heading', { name: 'Good. Work safely.' })).toBeInTheDocument();
    expect(sent(calls, 'POST /bookings/b1/checklist')).toEqual([]);
  });
});

describe('the booking page of the customer', () => {
  test('the code in big digits, left to right, a share text without names or address, and a new code', async () => {
    const calls = mockApi(customerApi(forCustomer(), { 'POST /bookings/b1/arrival-code': answer(forCustomer({ visit: { code: '9216' } })) }));
    renderAt('/bookings/b1');
    const box = await screen.findByTestId('arrival-code');
    expect(within(box).getByText('4071')).toHaveAttribute('dir', 'ltr');
    expect(box).toHaveTextContent('Give this code only when the worker is standing at your door.');
    const href = decodeURIComponent(within(box).getByRole('link', { name: 'Send the code to someone at home' }).getAttribute('href'));
    expect(href).toBe('https://wa.me/?text=A worker is coming to us. The code is 4071. Please give it only when the worker is standing at the door.');
    await press('Make a new code');
    expect(await screen.findByText('9216')).toBeInTheDocument();
    expect(sent(calls, 'POST /bookings/b1/arrival-code')).toEqual([{}]);
  });
  test('too many wrong tries: the old code is not shown any more, only "Make a new code"', async () => {
    mockApi(customerApi(forCustomer({ visit: { codeLocked: true } })));
    renderAt('/bookings/b1');
    const box = await screen.findByTestId('arrival-code');
    expect(box).toHaveTextContent('A wrong code was written too often. Make a new code and give it to the worker.');
    expect(box).not.toHaveTextContent('4071');
  });

  const waiting = (extra = {}) => forCustomer({ visit: { needsCheckIn: false, lastDay: TODAY, question: TODAY, days: [customerDay({ proof: 'word', provenAt: null })], ...extra }, visitActions: ['answer', 'new_code', 'place', 'report'], actions: ['report_no_show'] });
  test.each([
    ['Yes, the worker is here', { here: true }, 'Thank you. The arrival is confirmed.'],
    ['No, nobody is here', { here: false }, 'Saved. The worker was told.'],
  ])('an arrival without a code: "%s"', async (button, body, toast) => {
    const calls = mockApi(customerApi(waiting(), { 'POST /bookings/b1/arrival': answer(forCustomer({ visit: { code: null, days: [customerDay({ proof: 'customer' })] }, visitActions: ['place', 'report'] })) }));
    renderAt('/bookings/b1');
    const question = await screen.findByTestId('arrival-question');
    expect(question).toHaveTextContent('The worker says: "I have arrived." Is the worker with you?');
    const [yes, no] = ['Yes, the worker is here', 'No, nobody is here'].map((name) => within(question).getByRole('button', { name }));
    expect(yes.className).toBe(no.className); // a Yes is final: neither answer is pushed
    await press(button);
    expect(await screen.findByText(toast)).toBeInTheDocument();
    expect(sent(calls, 'POST /bookings/b1/arrival')).toEqual([body]);
    expect(await screen.findByText(/The arrival of today is confirmed/)).toBeInTheDocument();
  });
  test('a question of an earlier day names the day', async () => {
    mockApi(customerApi(waiting({ question: YESTERDAY, days: [customerDay({ day: YESTERDAY, proof: 'word', open: false })] })));
    renderAt('/bookings/b1');
    expect(await screen.findByRole('button', { name: 'Yes, the worker was here' })).toBeInTheDocument();
    expect(screen.getByTestId('arrival-question')).toHaveTextContent(/Was the worker with you on that day\?/);
  });
  test('after a No: what to do when he comes, and the quiet button', async () => {
    mockApi(customerApi(forCustomer({ visit: { needsCheckIn: false, lastDay: TODAY, days: [customerDay({ proof: 'word', customerSays: { here: false, at: at(TODAY, '09:10') } })] }, visitActions: ['say_arrived', 'new_code', 'place', 'report'] })));
    renderAt('/bookings/b1');
    expect(await screen.findByText('You said that nobody was here. If the worker comes, press the button below.')).toBeInTheDocument();
  });
  test('"The worker has arrived" asks once more, because it cannot be taken back', async () => {
    const calls = mockApi(customerApi(forCustomer(), { 'POST /bookings/b1/arrival': answer(forCustomer({ visit: { code: null, days: [customerDay({ by: 'customer', proof: 'customer' })] }, visitActions: ['place', 'report'] })) }));
    renderAt('/bookings/b1');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'The worker has arrived' }));
    const dialog = await screen.findByRole('dialog', { name: 'The worker has arrived' });
    expect(sent(calls, 'POST /bookings/b1/arrival')).toEqual([]);
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Yes, the worker is here' }));
    await screen.findByText(/The arrival of today is confirmed/);
    expect(sent(calls, 'POST /bookings/b1/arrival')).toEqual([{ here: true }]);
  });
  test('an old page that still says "did not come": the day of the arrival in words, and the way to "Report a problem"', async () => {
    mockApi(customerApi(forCustomer({ actions: ['report_no_show'] }), { 'POST /bookings/b1/no-show': { status: 400, data: { code: 'NO_SHOW_ARRIVED', params: { date: '2026-12-22' }, message: 'x' } } }));
    renderAt('/bookings/b1');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Worker did not come' }));
    await userEvent.setup().click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Worker did not come' }));
    expect(await screen.findByText(/The arrival of the worker was confirmed on .*Dec.*2026/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Report a problem' })).toHaveAttribute('href', '/bookings/b1/problem');
  });
  test('the customer never reads near, far or why there was no code', async () => {
    mockApi(customerApi(waiting()));
    renderAt('/bookings/b1');
    await screen.findByTestId('arrival-question');
    expect(screen.getByTestId('customer-visit').textContent).not.toMatch(/\bfar\b|cannot tell|at home\?|did not give/i);
  });
});

describe('"Save the place of work"', () => {
  const start = async (extra = {}) => {
    const calls = mockApi(customerApi(forCustomer(), extra));
    renderAt('/bookings/b1');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Save the place of work' }));
    expect(asked).toEqual([]); // first the question of the page, then the one of the browser
    expect(await screen.findByText('Are you now at the place where the work will be done?')).toBeInTheDocument();
    return calls;
  };
  test('Yes: the place is sent once and never shown; it can be deleted', async () => {
    phonePlace(HERE);
    const calls = await start({ 'POST /bookings/b1/work-place': answer(forCustomer({ visit: { placeSaved: true } })), 'DELETE /bookings/b1/work-place': answer(forCustomer()) });
    await press('Yes, I am there');
    expect(await screen.findByText('The place is saved.')).toBeInTheDocument();
    expect(sent(calls, 'POST /bookings/b1/work-place')).toEqual([{ reading: HERE }]);
    expect(document.body.textContent).not.toMatch(/33\.68|73\.04/);
    await press('Delete it');
    expect(await screen.findByText('The place is deleted.')).toBeInTheDocument();
  });
  test('Not now: nothing is asked and nothing is sent', async () => {
    phonePlace(HERE);
    const calls = await start();
    await press('Not now');
    expect(screen.getByRole('button', { name: 'Save the place of work' })).toBeInTheDocument();
    expect(asked).toEqual([]);
    expect(sent(calls, 'POST /bookings/b1/work-place')).toEqual([]);
  });
  test.each([
    ['denied', [1], /The phone does not allow us to look, so no place was saved/],
    ['failed', [2, 2], /The phone does not know where it is, so no place was saved/],
  ])('%s: said simply, and nothing is sent', async (_n, says, text) => {
    phonePlace(...says);
    const calls = await start();
    await press('Yes, I am there');
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(sent(calls, 'POST /bookings/b1/work-place')).toEqual([]);
  });
  test('too rough (over 1,000 m): the server refuses, and the page says what helps', async () => {
    phonePlace({ ...HERE, radius: 2400 });
    await start({ 'POST /bookings/b1/work-place': refused(400, 'PLACE_TOO_ROUGH') });
    await press('Yes, I am there');
    expect(await screen.findByText('The phone does not know its place well enough. Try again near a window.')).toBeInTheDocument();
  });
});
