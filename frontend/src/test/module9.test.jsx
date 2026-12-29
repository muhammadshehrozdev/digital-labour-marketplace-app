// Module 9: the screens of the two people. The card on the booking page, "Report a problem" step by step, the case page for
// each viewer and state, the voice recording, the notifications and the page help. Synthetic words only; the API is a table (mockApi).
import { afterEach, beforeAll, beforeEach, describe, test, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { mockApi } from './mockApi';
import { pathname, renderAt } from './renderApp';
import { VOICES, installSpeech, uninstallSpeech } from './speechMocks';
import { asCustomer, asWorker, booking, caseLine, caseRoute, claim, detail, found, installRecorder, personCase, recorders, refused, spoken, SUMMARY, tracksStopped, uninstallRecorder } from './module9Fixtures';
import { LanguageProvider } from '../i18n';
import { createTranslator, lookup } from '../i18n/translate';
import en from '../i18n/dictionaries/en';
import ur from '../i18n/dictionaries/ur';
import urLatn from '../i18n/dictionaries/ur-Latn';
import NotificationItem from '../features/notifications/NotificationItem';
import { CASE_TYPES, notificationLink, notificationTextKey } from '../features/notifications/notificationText';
import { pageHelpName } from '../features/assist/pageHelp';
import { claimText, mergeClaims, stateLine } from '../features/cases/caseText';
import { recordingType } from '../features/cases/recorder';

const t = createTranslator('en', en, en);
const money = (n) => `Rs ${n.toLocaleString('en')}`;
const OPEN = { caseActions: { open: ['quality', 'overcharge', 'damage', 'behaviour'], payments: [] } };
const button = (name) => screen.getByRole('button', { name });
const find = (name) => screen.findByRole('button', { name });
const flow = () => within(screen.getByTestId('case-flow'));
const card = (name) => flow().getByRole('radio', { name });

beforeAll(() => Promise.all([import('../pages/booking/BookingDetail'), import('../pages/cases/ReportProblem'), import('../pages/cases/CasePage'), import('../pages/public/HelpCentre')]));
beforeEach(() => { URL.createObjectURL = () => 'blob:voice'; URL.revokeObjectURL = () => {}; });
afterEach(() => { uninstallSpeech(); uninstallRecorder(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('words (caseText.js)', () => {
  test('a claim is one plain sentence, with its amount, and "cancelled" says who, from the reader\'s side', () => {
    expect(claimText(t, money, claim('not_paid'))).toBe('Money was not paid');
    expect(claimText(t, money, claim('not_paid', 2500))).toBe('Rs 2,500 was not paid');
    expect(claimText(t, money, claim('cancelled'))).toBe('The booking was cancelled');
    expect(claimText(t, money, claim('cancelled', null, 'me'))).toBe('I cancelled the booking');
    expect(claimText(t, money, claim('cancelled', null, 'me'), 'worker')).toBe('The worker cancelled the booking'); // read by the other person or an admin
    expect(claimText(t, money, claim('cancelled', null, 'other'), 'worker')).toBe('The customer cancelled the booking');
  });

  test('every claim, kind, decision and state has words in all three languages', () => {
    for (const dict of [en, ur, urLatn]) {
      for (const kind of ['price', 'asked_more', 'extra_cost', 'paid', 'not_paid']) expect(lookup(dict, `cases.claim.${kind}_amount`)).toContain('{amount}');
      for (const key of ['cases.claim.other', 'cases.whoReadsBehaviour', 'cases.noMoney', 'cases.decision.still_owed', 'cases.state.withdrawn']) expect(typeof lookup(dict, key), key).toBe('string');
    }
  });

  test('a text that was checked again keeps what the person took out and what he added by hand', () => {
    const removed = [claim('paid', 500)];
    const added = [claim('damage'), claim('price', 3000)];
    expect(mergeClaims([found('paid', { amount: 500 }), found('price', { amount: 2500, words: ['2500'] }), found('not_finished')], { removed, added })).toEqual([
      found('price', { amount: 3000, words: ['2500'], source: 'person' }), found('not_finished'), found('damage', { source: 'person' }),
    ]);
    expect(mergeClaims([found('paid', { amount: 800 })], { removed, added: [] })).toEqual([found('paid', { amount: 800 })]); // another amount is another sentence
  });

  test('the state of a case in one line', () => {
    const now = new Date('2026-12-25T00:00:00Z');
    const line = (extra, viewer = 'customer') => stateLine(caseLine(extra), viewer, now)[0];
    expect(line({})).toBe('cases.state.waiting');
    expect(line({ needsMe: true }, 'worker')).toBe('cases.state.yourTurn');
    expect(line({ needsMe: true, answered: true }, 'worker')).toBe('cases.state.question');
    expect(line({ needsMe: true })).toBe('cases.state.question'); // the opener is asked something
    expect(line({ answered: true })).toBe('cases.state.admin');
    expect(line({ answerDueAt: '2026-12-24T23:00:00Z' })).toBe('cases.state.admin');
    expect(line({ status: 'withdrawn' })).toBe('cases.state.withdrawn');
    expect(line({ status: 'decided' })).toBe('cases.state.decided');
  });
});

describe('the booking page', () => {
  test('one button when something can be reported; nothing at all when nothing can', async () => {
    mockApi(asCustomer(detail(OPEN)));
    const { unmount } = renderAt('/bookings/b1');
    expect(await screen.findByRole('heading', { name: 'Is there a problem?' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Report a problem' })).toHaveAttribute('href', '/bookings/b1/problem');
    unmount();
    mockApi(asCustomer(detail()));
    renderAt('/bookings/b1');
    await screen.findByText('BK-2026-000001');
    expect(screen.queryByText('Is there a problem?')).toBeNull();
  });

  test('a case is one line with its state and its button; the worker who must answer gets "Answer now"', async () => {
    mockApi(asWorker(detail({ cases: [caseLine({ needsMe: true }), caseLine({ _id: 'c0', kind: 'payment', status: 'decided', decision: { result: 'still_owed', amount: 1500 } })] })));
    renderAt('/worker/jobs/b1');
    const section = (await screen.findByRole('heading', { name: 'Is there a problem?' })).closest('section');
    expect(within(section).getByText('The work is bad or not complete')).toBeVisible();
    expect(within(section).getByText(/Your answer is needed, until/)).toBeVisible();
    expect(within(section).getByRole('link', { name: 'Answer now: The work is bad or not complete' })).toHaveAttribute('href', '/worker/jobs/b1/cases/c1');
    expect(within(section).getByText('Decision: Rs 1,500 still has to be paid')).toBeVisible();
    expect(within(section).queryByRole('link', { name: 'Report a problem' })).toBeNull();
  });

  test('an old kind of dispute: its own box says the decision, the line of the case does not say it a second time', async () => {
    const dispute = { type: 'no_show_contested', status: 'decided', reasonCode: null, note: '', openedAt: '2026-12-24T09:00:00Z', decidedAt: '2026-12-25T09:00:00Z', decision: 'no_show_rejected', decisionNote: '' };
    mockApi(asCustomer(detail({ dispute, cases: [caseLine({ kind: 'no_show_contested', status: 'decided', decision: { result: 'no_show_rejected', amount: null } })] })));
    renderAt('/bookings/b1');
    expect(await screen.findByText(en.booking.dispute.decision.no_show_rejected)).toBeVisible(); // findByText: exactly one
    const section = screen.getByRole('heading', { name: 'Is there a problem?' }).closest('section');
    expect(within(section).getByTestId('case-state')).toHaveTextContent(en.cases.state.decided);
    expect(within(section).getByRole('link', { name: /^Open: / })).toHaveAttribute('href', '/bookings/b1/cases/c1');
  });

  test('a payment that is not right: ask the admin; an open case shows that; a decision stands under the record', async () => {
    const pay = (extra) => ({ _id: 'p1', kind: 'final', amount: 2500, method: 'cash', paidOn: '2026-12-22', recordedBy: 'customer', status: 'disputed', disputeReason: 'not_received', ...extra });
    const summary = { ...SUMMARY, disputed: 2500, records: 1, state: 'has_dispute' };
    mockApi(asWorker(detail({ payments: [pay()], paymentSummary: summary, caseActions: { open: [], payments: ['p1'] } })));
    const first = renderAt('/worker/jobs/b1');
    expect(await screen.findByRole('link', { name: 'Ask the admin to decide' })).toHaveAttribute('href', '/worker/jobs/b1/problem?payment=p1');
    first.unmount();
    mockApi(asWorker(detail({ payments: [pay()], paymentSummary: summary, cases: [caseLine({ kind: 'payment', payment: 'p1' })] })));
    const second = renderAt('/worker/jobs/b1');
    expect(await screen.findByRole('link', { name: 'An admin is asked about this payment.' })).toHaveAttribute('href', '/worker/jobs/b1/cases/c1');
    second.unmount();
    mockApi(asWorker(detail({ payments: [pay({ decision: { result: 'other_amount', amount: 2000, at: '2026-12-26T00:00:00Z', caseCode: 'DC-2026-000001' } })], paymentSummary: { ...SUMMARY, confirmedPaid: 2000, balance: 500, records: 1, state: 'part_paid' } })));
    renderAt('/worker/jobs/b1');
    expect(await within(await screen.findByTestId('payment-records')).findByText('Decision: the amount was Rs 2,000')).toBeVisible();
  });
});

describe('the two printed pages', () => {
  const pay = { _id: 'p1', kind: 'final', amount: 2500, method: 'cash', paidOn: '2026-12-22', recordedBy: 'worker', status: 'disputed', disputeReason: 'wrong_amount', decision: { result: 'other_amount', amount: 2000 } };
  test('the payment record: the decision stands next to the mark, so the row and the total fit together', async () => {
    mockApi(asCustomer(detail({ payments: [pay], paymentSummary: { ...SUMMARY, confirmedPaid: 2000, balance: 500, records: 1, state: 'part_paid' } })));
    renderAt('/bookings/b1/payment-record');
    const cells = within((await screen.findByRole('cell', { name: /Not right/ })).closest('tr'));
    expect(cells.getByText('Rs 2,500')).toBeVisible();
    expect(cells.getByText('Decision: the amount was Rs 2,000')).toBeVisible();
  });
  test('the work record too', async () => {
    const record = { code: 'BK-2026-000001', booking: { ...booking(), customerName: 'Sara Khan', workerName: 'Bilal Ahmed' }, entries: [], photos: [], payments: [pay], check: { at: '2026-12-24T09:00:00Z', state: 'none', problems: [], waiting: [], before: [] }, receipt: null };
    mockApi(asCustomer({ 'GET /bookings/b1/record': { status: 200, data: { record } } }));
    renderAt('/bookings/b1/record');
    expect(await screen.findByText('Decision: the amount was Rs 2,000')).toBeVisible();
  });
});

describe('report a problem', () => {
  const report = (routes = {}, extra = OPEN) => mockApi(asCustomer({
    ...detail(extra),
    'POST /cases/understand': { status: 200, data: { claims: [found('bad_quality', { source: 'card' }), found('extra_cost', { amount: 800, words: ['800'] })] } },
    'POST /bookings/b1/cases': (config, body) => ({ status: 201, data: { case: personCase({ kind: body.kind, statement: spoken({ card: body.card, text: body.text, claims: body.claims, recording: null }), actions: { ...personCase().actions, record: ['statement'] } }) } }),
    ...routes,
  }));

  test('five steps: about, what happened, own words, "did we understand you right?", send; one sentence is taken out, one is added', async () => {
    const user = userEvent.setup();
    const calls = report();
    renderAt('/bookings/b1/problem');
    expect(await screen.findByRole('heading', { name: 'What is it about?' })).toBeVisible();
    expect(flow().getAllByRole('radio').map((r) => r.value)).toEqual(['quality', 'overcharge', 'damage', 'behaviour']); // only what the server allows
    await user.click(button('Next'));
    expect(screen.getByText('Choose one card first.')).toBeVisible();
    await user.click(card(/The work is bad or not complete/));
    await user.click(button('Next'));

    expect(screen.getByRole('heading', { name: 'What happened? Choose the most important thing.' })).toHaveFocus();
    expect(flow().getAllByRole('radio').map((r) => r.value)).toEqual(['bad_quality', 'not_finished', 'finished', 'extra_cost', 'other']);
    await user.click(card(/The work is bad/));
    await user.click(button('Next'));

    expect(screen.getByText('The other person and the admin can read this.')).toBeVisible();
    await user.type(screen.getByRole('textbox', { name: /Tell it in your own words/ }), 'Water comes out, he wants 800 more');
    await user.click(button('Next'));

    expect(await screen.findByRole('heading', { name: 'Did we understand you right?' })).toBeVisible();
    expect(calls.find((c) => c.key === 'POST /cases/understand').body).toEqual({ bookingId: 'b1', kind: 'quality', card: 'bad_quality', text: 'Water comes out, he wants 800 more' });
    const list = screen.getByTestId('claims');
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByText('Rs 800 extra for work or material')).toBeVisible();
    await user.click(button('I did not say this: The work is bad'));
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);

    await user.click(button('Add something'));
    const dialog = screen.getByRole('dialog', { name: 'Add something' });
    expect(within(dialog).queryByRole('radio', { name: /Extra work or material/ })).toBeNull(); // already in the list
    expect(within(dialog).queryByRole('radio', { name: /The behaviour was bad/ })).toBeNull(); // the other person would read it
    await user.click(within(dialog).getByRole('radio', { name: /Money was paid/ }));
    await user.type(within(dialog).getByRole('textbox', { name: /How much money/ }), '2000');
    await user.click(within(dialog).getByRole('button', { name: 'Add this' }));
    expect(within(screen.getByTestId('claims')).getByText('Rs 2,000 was paid')).toBeVisible();
    await user.click(button('Next'));

    expect(screen.getByRole('heading', { name: 'Look at it once more' })).toBeVisible();
    expect(screen.getByText('Water comes out, he wants 800 more')).toBeVisible();
    await user.click(button('Send to the admin'));
    expect(await screen.findByText('Sent. Thank you for telling us.')).toBeVisible();
    expect(calls.find((c) => c.key === 'POST /bookings/b1/cases').body).toEqual({ kind: 'quality', card: 'bad_quality', text: 'Water comes out, he wants 800 more', claims: [claim('extra_cost', 800), claim('paid', 2000)] });
    expect(screen.getByText('The other person can answer for 3 days.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open the case' })).toHaveAttribute('href', '/bookings/b1/cases/c1');
  });

  test('without words nobody is asked anything on the way; back and forward loses nothing', async () => {
    const user = userEvent.setup();
    const calls = report();
    renderAt('/bookings/b1/problem');
    await user.click(await screen.findByRole('radio', { name: /Something was damaged/ }));
    await user.click(button('Next'));
    await user.click(card(/Something was damaged or lost/));
    await user.click(button('Next'));
    await user.click(button('Next')); // no words
    expect(within(screen.getByTestId('claims')).getByText('Something was damaged or lost')).toBeVisible();
    await user.click(button('Back'));
    await user.click(button('Back'));
    expect(card(/Something was damaged or lost/)).toBeChecked();
    await user.click(button('Back'));
    expect(card(/Something was damaged/)).toBeChecked();
    await user.click(card(/Bad behaviour/)); // another kind: the old card does not fit any more
    await user.click(button('Next'));
    expect(flow().getAllByRole('radio').filter((r) => r.checked)).toEqual([]);
    expect(calls.some((c) => c.key === 'POST /cases/understand')).toBe(false);
  });

  test('"Something else" without words is not enough; a greeting alone can be sent although nothing was found in it', async () => {
    const user = userEvent.setup();
    const calls = report({ 'POST /cases/understand': { status: 200, data: { claims: [] } } });
    renderAt('/bookings/b1/problem');
    await user.click(await screen.findByRole('radio', { name: /More was asked for/ }));
    await user.click(button('Next'));
    await user.click(card(/Something else/));
    await user.click(button('Next'));
    await user.click(button('Next'));
    expect(screen.getByText('Choose a card, or tell it in your own words.')).toBeVisible();
    await user.type(screen.getByRole('textbox', { name: /Tell it in your own words/ }), 'Hello');
    await user.click(button('Next'));
    expect(await screen.findByText(/We did not pick out any sentence/)).toBeVisible();
    await user.click(button('Next'));
    await user.click(button('Send to the admin'));
    await screen.findByText('Sent. Thank you for telling us.');
    expect(calls.find((c) => c.key === 'POST /bookings/b1/cases').body).toEqual({ kind: 'overcharge', card: null, text: 'Hello', claims: [] });
  });

  test('an amount can be changed on its card; "cancelled" asks who', async () => {
    const user = userEvent.setup();
    const calls = report();
    renderAt('/bookings/b1/problem');
    await user.click(await screen.findByRole('radio', { name: /More was asked for/ }));
    await user.click(button('Next'));
    await user.click(card(/More was asked for than agreed/));
    await user.click(button('Next'));
    await user.click(button('Next'));
    await user.click(button('Write the amount: More was asked for than agreed'));
    await user.type(within(screen.getByRole('dialog')).getByRole('textbox', { name: /How much money/ }), '5000');
    await user.click(button('Save the amount'));
    expect(within(screen.getByTestId('claims')).getByText('Rs 5,000 was asked for')).toBeVisible();
    await user.click(button('Add something'));
    await user.click(within(screen.getByRole('dialog')).getByRole('radio', { name: /The booking was cancelled/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('radio', { name: /The other person/ }));
    await user.click(button('Add this'));
    expect(within(screen.getByTestId('claims')).getByText('The other person cancelled the booking')).toBeVisible();
    await user.click(button('Next'));
    await user.click(button('Send to the admin'));
    await screen.findByText('Sent. Thank you for telling us.');
    expect(calls.find((c) => c.key === 'POST /bookings/b1/cases').body.claims).toEqual([claim('asked_more', 5000), claim('cancelled', null, 'other')]);
  });

  test('bad behaviour: the emergency line on top, only the admin reads the words, and the sentence about behaviour can be added', async () => {
    const user = userEvent.setup();
    report();
    renderAt('/bookings/b1/problem');
    await user.click(await screen.findByRole('radio', { name: /Bad behaviour/ }));
    await user.click(button('Next'));
    expect(screen.getByText(/In an emergency call 1122 \(Rescue\) or 15 \(Police\)/)).toBeVisible();
    await user.click(card(/The behaviour was bad/));
    await user.click(button('Next'));
    expect(screen.getByText(/Only the admin can read this\. The other person is told only/)).toBeVisible();
    expect(screen.queryByText('The other person and the admin can read this.')).toBeNull();
  });

  test('a payment: the kind is fixed, the payment is named, and its id is sent', async () => {
    const user = userEvent.setup();
    const calls = report({}, { payments: [{ _id: 'p1', kind: 'final', amount: 2500, method: 'cash', paidOn: '2026-12-22', recordedBy: 'customer', status: 'disputed', disputeReason: 'not_received' }], caseActions: { open: [], payments: ['p1'] } });
    renderAt('/bookings/b1/problem?payment=p1');
    expect(await screen.findByText('This is about the payment of Rs 2,500.')).toBeVisible();
    await user.click(card(/Money was paid/));
    await user.click(button('Next'));
    await user.click(button('Next'));
    await user.click(button('Next'));
    await user.click(button('Send to the admin'));
    await screen.findByText('Sent. Thank you for telling us.');
    expect(calls.find((c) => c.key === 'POST /bookings/b1/cases').body).toEqual({ kind: 'payment', paymentId: 'p1', card: 'paid', text: '', claims: [claim('paid')] });
  });

  test('a phone number in the words is refused at the words; a booking that has changed meanwhile gives a clear sentence, not a code', async () => {
    const user = userEvent.setup();
    let first = true;
    report({
      'POST /cases/understand': () => { if (first) { first = false; return refused(400, 'VALIDATION_FAILED', [{ field: 'text', code: 'TEXT_HAS_CONTACT_INFO', message: 'x' }]); } return { status: 200, data: { claims: [] } }; },
      'POST /bookings/b1/cases': refused(409, 'CASE_NOT_ALLOWED'),
    });
    renderAt('/bookings/b1/problem');
    await user.click(await screen.findByRole('radio', { name: /Something was damaged/ }));
    await user.click(button('Next'));
    await user.click(card(/Something was damaged or lost/));
    await user.click(button('Next'));
    await user.type(screen.getByRole('textbox', { name: /Tell it in your own words/ }), 'Call 03001234567');
    await user.click(button('Next'));
    expect(await screen.findByText(en.errors.TEXT_HAS_CONTACT_INFO)).toBeVisible();
    await user.clear(screen.getByRole('textbox', { name: /Tell it in your own words/ }));
    await user.type(screen.getByRole('textbox', { name: /Tell it in your own words/ }), 'The door');
    await user.click(button('Next'));
    await screen.findByRole('heading', { name: 'Did we understand you right?' });
    await user.click(button('Next'));
    await user.click(button('Send to the admin'));
    expect(await screen.findByText(/Perhaps the booking has just changed/)).toBeVisible();
    expect(document.body.textContent).not.toContain('CASE_NOT_ALLOWED');
  });

  test('the server does not answer: the page says so and "Try again" goes on', async () => {
    const user = userEvent.setup();
    let works = false;
    const meta = asCustomer()['GET /meta/cases'];
    mockApi(asCustomer({ ...detail(OPEN), 'GET /meta/cases': () => (works ? meta : refused(500, 'SERVER_ERROR')) }));
    renderAt('/bookings/b1/problem');
    const again = await find('Try again');
    works = true;
    await user.click(again);
    expect(await screen.findByRole('heading', { name: 'What is it about?' })).toBeVisible();
  });

  test('a sentence added by hand is enough, also when the words are taken away again', async () => {
    const user = userEvent.setup();
    const calls = mockApi(asCustomer({ ...detail(OPEN), 'POST /cases/understand': { status: 200, data: { claims: [] } }, 'POST /bookings/b1/cases': { status: 201, data: { case: personCase() } } }));
    renderAt('/bookings/b1/problem');
    await user.click(await screen.findByRole('radio', { name: /The work is bad or not complete/ }));
    await user.click(button('Next'));
    await user.click(card(/Something else/));
    await user.click(button('Next'));
    const words = () => screen.getByRole('textbox', { name: /Tell it in your own words/ });
    await user.type(words(), 'salam');
    await user.click(button('Next'));
    await user.click(await find('Add something'));
    await user.click(await screen.findByRole('radio', { name: /Something was damaged or lost/ }));
    await user.click(button('Add this'));
    await user.click(button('Back'));
    await user.clear(words());
    await user.click(button('Next'));
    await screen.findByRole('heading', { name: 'Did we understand you right?' });
    await user.click(button('Next'));
    await user.click(button('Send to the admin'));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /bookings/b1/cases')?.body).toEqual({ kind: 'quality', card: null, text: '', claims: [claim('damage')] }));
  });

  test('nothing to report: a friendly page; leaving a half written report asks first', async () => {
    const user = userEvent.setup();
    mockApi(asCustomer(detail()));
    const { unmount } = renderAt('/bookings/b1/problem');
    expect(await screen.findByText('Nothing can be reported for this booking now.')).toBeVisible();
    unmount();
    report();
    renderAt('/bookings/b1/problem');
    await user.click(await screen.findByRole('radio', { name: /Something was damaged/ }));
    await user.click(screen.getByRole('link', { name: 'Back to the booking' }));
    expect(await screen.findByText('Your report is not sent yet. Leave this page?')).toBeVisible();
    expect(pathname()).toBe('/bookings/b1/problem');
  });

  test('in Urdu, right to left, the same steps and no English left over', async () => {
    const user = userEvent.setup();
    report();
    renderAt('/bookings/b1/problem', { language: 'ur' });
    expect(await screen.findByRole('heading', { name: 'مسئلہ کس بارے میں ہے؟' })).toBeVisible();
    expect(document.documentElement.dir).toBe('rtl');
    await user.click(card(/کام خراب یا ادھورا ہے/));
    await user.click(button('آگے'));
    expect(screen.getByRole('heading', { name: 'کیا ہوا؟ سب سے اہم بات چنیں۔' })).toBeVisible();
    const main = document.querySelector('main').textContent.replace(/BK-2026-000001|House wiring|Bilal Ahmed/g, '');
    expect(main).not.toMatch(/[A-Za-z]{4,}/);
  });
});

describe('the case page', () => {
  test('the opener: his own sentences and words, the waiting line, and "We solved it ourselves" after a question', async () => {
    const user = userEvent.setup();
    const calls = mockApi(asCustomer({ ...caseRoute({ answerDueAt: '2099-01-01T00:00:00Z' }), 'POST /cases/c1/withdraw': { status: 200, data: { case: personCase({ status: 'withdrawn', actions: { answer: false, withdraw: false, reply: [], record: [], deleteRecording: false } }) } } }));
    renderAt('/bookings/b1/cases/c1');
    const said = (await screen.findByRole('heading', { name: 'What you said' })).closest('section');
    expect(within(said).getByText('The work is bad')).toBeVisible();
    expect(within(said).getByText('Water comes out')).toBeVisible();
    expect(screen.getByText(/Waiting for the other person until/)).toBeVisible();
    expect(screen.getByText('The other person has not answered yet.')).toBeVisible();
    await user.click(button('We solved it ourselves'));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/You cannot report the same problem again/)).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'We solved it ourselves' }));
    expect(await screen.findByText('Closed. You solved it yourselves.')).toBeVisible();
    expect(calls.some((c) => c.key === 'POST /cases/c1/withdraw')).toBe(true);
    expect(screen.queryByRole('button', { name: 'We solved it ourselves' })).toBeNull();
  });

  const toAnswer = (extra = {}) => ({ me: 'worker', otherName: 'Sara K.', statement: spoken(), needsMe: true, actions: { answer: true, withdraw: false, reply: [], record: [], deleteRecording: true }, answerDueAt: '2099-01-01T00:00:00Z', ...extra });

  test('the other person reads what was said, agrees or not, picks a card, speaks and sends', async () => {
    const user = userEvent.setup();
    const calls = mockApi(asWorker({
      ...caseRoute(toAnswer()), 'POST /cases/understand': { status: 200, data: { claims: [found('finished', { source: 'card' })] } },
      'POST /cases/c1/answer': { status: 200, data: { case: personCase(toAnswer({ needsMe: false, answered: true, answer: spoken({ card: 'finished', stance: 'disagree', text: 'I did it all', claims: [claim('finished')], recording: null }), actions: { answer: false, withdraw: false, reply: [], record: [], deleteRecording: true } })) } },
    }));
    renderAt('/worker/jobs/b1/cases/c1');
    expect(await screen.findByText(/You can answer until .* Not answering is not a fault\./)).toBeVisible();
    await user.click(button('Tell your side'));
    expect(screen.getByRole('heading', { name: 'Do you agree with the other person?' })).toHaveFocus();
    await user.click(card(/I do not agree/));
    await user.click(button('Next'));
    await user.click(card(/The work was finished/));
    await user.click(button('Next'));
    await user.type(screen.getByRole('textbox', { name: /Tell it in your own words/ }), 'I did it all');
    await user.click(button('Next'));
    await screen.findByRole('heading', { name: 'Did we understand you right?' });
    await user.click(button('Next'));
    await user.click(button('Send to the admin'));
    expect(await screen.findByText('Your answer was sent.')).toBeVisible();
    expect(calls.find((c) => c.key === 'POST /cases/c1/answer').body).toEqual({ stance: 'disagree', card: 'finished', text: 'I did it all', claims: [claim('finished')] });
    const mine = screen.getByRole('heading', { name: 'What you said' }).closest('section');
    expect(within(mine).getByText('I do not agree')).toBeVisible();
    expect(within(mine).getByText('The work was finished')).toBeVisible();
  });

  test('"This is right" is enough: no card is asked for', async () => {
    const user = userEvent.setup();
    const calls = mockApi(asWorker({ ...caseRoute(toAnswer()), 'POST /cases/c1/answer': { status: 200, data: { case: personCase(toAnswer({ needsMe: false })) } } }));
    renderAt('/worker/jobs/b1/cases/c1');
    await user.click(await find('Tell your side'));
    await user.click(card(/This is right/));
    await user.click(button('Next'));
    await user.click(button('Next')); // no words
    await user.click(button('Send to the admin'));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /cases/c1/answer')?.body).toEqual({ stance: 'agree', card: null, text: '', claims: [] }));
  });

  test('a card that was chosen before "This is right" is not sent with it', async () => {
    const user = userEvent.setup();
    const calls = mockApi(asWorker({ ...caseRoute(toAnswer()), 'POST /cases/c1/answer': { status: 200, data: { case: personCase(toAnswer({ needsMe: false })) } } }));
    renderAt('/worker/jobs/b1/cases/c1');
    await user.click(await find('Tell your side'));
    await user.click(card(/I do not agree/));
    await user.click(button('Next'));
    await user.click(card(/The work was finished/));
    await user.click(button('Back'));
    await user.click(card(/This is right/));
    await user.click(button('Next'));
    await user.click(button('Next')); // no words
    expect(screen.queryByText('The work was finished')).toBeNull();
    await user.click(button('Send to the admin'));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /cases/c1/answer')?.body).toEqual({ stance: 'agree', card: null, text: '', claims: [] }));
  });

  test('the sentences of an old dispute: a line says that nobody has checked them', async () => {
    mockApi(asWorker(caseRoute(toAnswer({ kind: 'completion_contested', statement: spoken({ confirmed: false }) }))));
    renderAt('/worker/jobs/b1/cases/c1');
    expect(await screen.findByText(/The website picked these sentences out of the note/)).toBeVisible();
  });

  test('the cards cannot be loaded: a sentence with "Try again" instead of a dead button', async () => {
    const user = userEvent.setup();
    let works = false;
    const meta = asWorker()['GET /meta/cases'];
    mockApi(asWorker({ ...caseRoute(toAnswer()), 'GET /meta/cases': () => (works ? meta : refused(500, 'SERVER_ERROR')) }));
    renderAt('/worker/jobs/b1/cases/c1');
    const again = await find('Try again');
    works = true;
    await user.click(again);
    await waitFor(() => expect(button('Tell your side')).toBeEnabled());
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  test('a behaviour case for the other person: only that there is a question, nothing of the words, no "do you agree?"', async () => {
    const user = userEvent.setup();
    mockApi(asWorker(caseRoute(toAnswer({ kind: 'behaviour', statement: null, cards: ['behaviour'] }))));
    renderAt('/worker/jobs/b1/cases/c1');
    expect(await screen.findByText(/The other person has asked a question about behaviour/)).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'What the other person said' })).toBeNull();
    await user.click(button('Tell your side'));
    expect(screen.queryByText('Do you agree with the other person?')).toBeNull();
    expect(screen.getByRole('textbox', { name: /Tell it in your own words/ })).toBeVisible();
    expect(screen.getByText('Only the admin can read this.')).toBeVisible();
  });

  test('the opener of a behaviour case is told that an answer exists, not what it says', async () => {
    mockApi(asCustomer(caseRoute({ kind: 'behaviour', answered: true, answer: null })));
    renderAt('/bookings/b1/cases/c1');
    expect(await screen.findByText('The other person has answered. Only the admin can read it.')).toBeVisible();
  });

  test('a question of the admin: ready words or own words, with a place to reply', async () => {
    const user = userEvent.setup();
    const q = (extra) => ({ _id: 'q1', code: 'how_much', text: '', askedAt: '2026-12-25T00:00:00Z', dueAt: '2026-12-28T00:00:00Z', reply: null, ...extra });
    const done = q({ _id: 'q0', code: null, text: 'Which wall?', reply: { at: '2026-12-25T10:00:00Z', text: 'The kitchen wall', recording: null } });
    const calls = mockApi(asCustomer({
      ...caseRoute({ needsMe: true, questions: [done, q()], actions: { answer: false, withdraw: true, reply: ['q1'], record: [], deleteRecording: true } }),
      'POST /cases/c1/questions/q1/reply': { status: 200, data: { case: personCase({ questions: [done, q({ reply: { at: '2026-12-26T00:00:00Z', text: 'About 800', recording: null } })] }) } },
    }));
    renderAt('/bookings/b1/cases/c1');
    const section = (await screen.findByRole('heading', { name: 'The admin asks you' })).closest('section');
    expect(within(section).getByText('Which wall?')).toBeVisible();
    expect(within(section).getByText('The kitchen wall')).toBeVisible();
    expect(within(section).getByText('How much money was it?')).toBeVisible();
    await user.type(within(section).getByRole('textbox', { name: 'Your answer' }), 'About 800');
    await user.click(within(section).getByRole('button', { name: 'Send the answer' }));
    expect(await screen.findByText('About 800')).toBeVisible();
    expect(calls.find((c) => c.key === 'POST /cases/c1/questions/q1/reply').body).toEqual({ text: 'About 800' });
  });

  test('a decision: the words, the amount, the note of the admin, and that the app moves no money', async () => {
    mockApi(asCustomer(caseRoute({ kind: 'payment', status: 'decided', closedAt: '2026-12-26T00:00:00Z', payment: { id: 'p1', amount: 2500, recordedBy: 'customer' }, decision: { result: 'other_amount', amount: 2000, note: 'Both told the same on the phone.', at: '2026-12-26T00:00:00Z' }, actions: { answer: false, withdraw: false, reply: [], record: [], deleteRecording: false } })));
    renderAt('/bookings/b1/cases/c1');
    const section = (await screen.findByRole('heading', { name: 'Decision: the amount was Rs 2,000' })).closest('section');
    expect(within(section).getByText('Both told the same on the phone.')).toBeVisible();
    expect(within(section).getByText(/The app does not move money, and this is not legal advice/)).toBeVisible();
    expect(within(section).getByText(/The decision is final/)).toBeVisible();
    expect(screen.getByText('This is about the payment of Rs 2,500.')).toBeVisible();
  });

  test('an old kind shows the old words of its decision', async () => {
    mockApi(asCustomer(caseRoute({ kind: 'completion_contested', fromDispute: true, status: 'decided', decision: { result: 'not_done_no_fault', amount: null, note: 'Nobody could show it.', at: '2026-12-26T00:00:00Z' }, statement: spoken({ card: 'not_finished', claims: [claim('not_finished')], recording: null }) })));
    renderAt('/bookings/b1/cases/c1');
    expect(await screen.findByRole('heading', { name: en.booking.dispute.decision.not_done_no_fault })).toBeVisible();
  });

  test('everything is read aloud: the sentences by the voice of the language, the own words after them', async () => {
    const user = userEvent.setup();
    const synth = installSpeech({ voices: [VOICES.en, VOICES.ur] });
    mockApi(asCustomer(caseRoute({ statement: spoken({ claims: [claim('extra_cost', 800)], recording: null }) })));
    renderAt('/bookings/b1/cases/c1');
    await user.click(await find('Hear it: What you said'));
    await waitFor(() => expect(synth.last?.text).toContain('800 rupees extra for work or material'));
  });

  test('somebody else\'s case: not found, without telling more', async () => {
    mockApi(asCustomer({ 'GET /cases/c1': refused(404, 'CASE_NOT_FOUND') }));
    renderAt('/bookings/b1/cases/c1');
    expect(await screen.findByRole('heading', { name: 'This case was not found' })).toBeVisible();
  });
});

describe('the own voice', () => {
  const withRecording = (extra = {}) => personCase({ statement: spoken({ recording: { _id: 'r1', status: 'kept', seconds: 7, at: '2026-12-24T09:05:00Z', ...extra } }) });

  test('which kind of recording this browser makes; none without a recorder', () => {
    expect(recordingType()).toBeNull();
    installRecorder();
    expect(recordingType()).toBe('audio/webm;codecs=opus');
    installRecorder({ types: ['audio/mp4'] });
    expect(recordingType()).toBe('audio/mp4');
    installRecorder({ types: ['video/webm'] });
    expect(recordingType()).toBeNull();
  });

  test('record, listen, send; the microphone is switched off afterwards', async () => {
    const user = userEvent.setup();
    installRecorder();
    const calls = mockApi(asCustomer({ ...caseRoute({ actions: { ...personCase().actions, record: ['statement'] } }), 'POST /cases/c1/recordings': { status: 201, data: { case: withRecording() } } }));
    renderAt('/bookings/b1/cases/c1');
    expect(await screen.findByText('Only you and the admin can hear this. Do not say phone numbers or addresses.')).toBeVisible();
    expect(screen.getByText('The website does not understand a recording. The admin listens to it.')).toBeVisible();
    await user.click(button('Record your voice'));
    expect(await find('Stop recording')).toBeVisible();
    expect(recorders[0].options).toMatchObject({ mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 24000 });
    await user.click(button('Stop recording'));
    expect(tracksStopped).toBe(1);
    expect(await find('Listen to your recording')).toBeVisible();
    await user.click(button('Send this recording'));
    expect(await screen.findByText('Your recording, 7 seconds')).toBeVisible();
    const sent = calls.find((c) => c.key === 'POST /cases/c1/recordings').body;
    expect(sent).toMatchObject({ for: 'statement', seconds: '1', consent: 'true' });
    expect(sent.recording.type).toMatch(/^audio\/webm/);
    expect(button('Delete my recording')).toBeVisible();
  });

  test('no recorder in this browser: no button; a blocked microphone: a clear sentence', async () => {
    const user = userEvent.setup();
    const route = caseRoute({ actions: { ...personCase().actions, record: ['statement'] } });
    mockApi(asCustomer(route));
    const { unmount } = renderAt('/bookings/b1/cases/c1');
    await screen.findByRole('heading', { name: 'What you said' });
    expect(screen.queryByRole('button', { name: 'Record your voice' })).toBeNull();
    unmount();
    installRecorder({ allowed: false });
    mockApi(asCustomer(route));
    renderAt('/bookings/b1/cases/c1');
    await user.click(await find('Record your voice'));
    expect(await screen.findByText(/The microphone could not be used/)).toBeVisible();
  });

  test('a report about behaviour can be answered with the voice alone: nothing is sent before the recording is', async () => {
    const user = userEvent.setup();
    installRecorder();
    const waiting = { me: 'worker', kind: 'behaviour', statement: null, answer: null, needsMe: true, actions: { answer: true, withdraw: false, reply: [], record: [], deleteRecording: true } };
    const voiced = personCase({ ...waiting, needsMe: false, answered: true, answer: spoken({ card: null, text: '', claims: [], recording: { _id: 'r1', status: 'kept', seconds: 4, at: 'x' } }), actions: { ...waiting.actions, answer: false } });
    let sends = 0;
    const calls = mockApi(asWorker({ ...caseRoute(waiting), 'POST /cases/c1/answer': { status: 200, data: { case: voiced } }, 'POST /cases/c1/recordings': () => { sends += 1; return sends === 1 ? refused(500, 'SERVER_ERROR') : { status: 201, data: { case: voiced } }; } }));
    renderAt('/worker/jobs/b1/cases/c1');
    await user.click(await find('Tell your side'));
    await user.click(button('Answer with my voice instead'));
    expect(screen.getByText(/You do not have to write anything/)).toBeVisible();
    await user.click(button('Record your voice'));
    await user.click(await find('Stop recording'));
    await find('Send this recording');
    expect(calls.some((c) => c.key.startsWith('POST'))).toBe(false);
    await user.click(button('Send this recording'));
    await waitFor(() => expect(sends).toBe(1));
    await user.click(await find('Send this recording')); // the first try failed: the recording is still there, and the answer is not sent twice
    expect(await screen.findByText('You answered with your voice.')).toBeVisible();
    expect(screen.getByText('Your recording, 4 seconds')).toBeVisible();
    expect(calls.filter((c) => c.key === 'POST /cases/c1/answer').map((c) => c.body)).toEqual([{ stance: null, card: null, text: '', claims: [], voice: true }]);
    expect(calls.filter((c) => c.key === 'POST /cases/c1/recordings').at(-1).body).toMatchObject({ for: 'statement' });
  });

  test('a question can be answered with the voice alone; without a recorder there is no such button', async () => {
    const user = userEvent.setup();
    const q = (reply) => ({ _id: 'q1', code: 'when', text: '', askedAt: '2026-12-25T00:00:00Z', dueAt: '2026-12-28T00:00:00Z', reply });
    const asked = { needsMe: true, questions: [q(null)], actions: { answer: false, withdraw: true, reply: ['q1'], record: [], deleteRecording: true } };
    const done = personCase({ questions: [q({ at: 'x', text: '', recording: { _id: 'r2', status: 'kept', seconds: 5, at: 'x' } })] });
    const table = asCustomer({ ...caseRoute(asked), 'POST /cases/c1/questions/q1/reply': { status: 200, data: { case: done } }, 'POST /cases/c1/recordings': { status: 201, data: { case: done } } });
    mockApi(table);
    const { unmount } = renderAt('/bookings/b1/cases/c1');
    await screen.findByRole('heading', { name: 'The admin asks you' });
    expect(screen.queryByRole('button', { name: 'Answer with my voice instead' })).toBeNull();
    unmount();
    installRecorder();
    const calls = mockApi(table);
    renderAt('/bookings/b1/cases/c1');
    await user.click(await find('Answer with my voice instead'));
    await user.click(button('Record your voice'));
    await user.click(await find('Stop recording'));
    await user.click(await find('Send this recording'));
    expect(await screen.findByText('You answered with your voice.')).toBeVisible();
    expect(calls.find((c) => c.key === 'POST /cases/c1/questions/q1/reply').body).toEqual({ text: '', voice: true });
    expect(calls.find((c) => c.key === 'POST /cases/c1/recordings').body).toMatchObject({ for: 'q1' });
  });

  test('deleting asks first; a deleted recording says so', async () => {
    const user = userEvent.setup();
    const calls = mockApi(asCustomer({ 'GET /cases/c1': { status: 200, data: { case: withRecording() } }, 'DELETE /cases/c1/recordings/r1': { status: 200, data: { case: withRecording({ status: 'deleted' }) } } }));
    renderAt('/bookings/b1/cases/c1');
    await user.click(await find('Delete my recording'));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete my recording' }));
    expect((await screen.findAllByText('The recording was deleted.')).length).toBeGreaterThan(0);
    expect(calls.some((c) => c.key === 'DELETE /cases/c1/recordings/r1')).toBe(true);
  });
});

describe('notifications, help and guides', () => {
  const item = (type, params) => ({ _id: 'n1', type, read: false, createdAt: '2026-12-24T09:00:00Z', params: { bookingId: 'b1', bookingCode: 'BK-2026-000001', caseId: 'c1', ...params } });
  const show = (n) => render(<MemoryRouter><LanguageProvider initialLanguage="en"><NotificationItem n={n} /></LanguageProvider></MemoryRouter>);

  test('five types, each with words in three languages and a link to the case', () => {
    expect(CASE_TYPES).toHaveLength(5);
    for (const type of CASE_TYPES) {
      expect(notificationLink(item(type), 'worker')).toBe('/worker/jobs/b1/cases/c1');
      expect(notificationLink(item(type), 'customer')).toBe('/bookings/b1/cases/c1');
      for (const dict of [en, ur, urLatn]) expect(typeof lookup(dict, `${notificationTextKey(type)}.text`), type).toBe('string');
    }
  });

  test('the kind of the case and the words of a decision, old and new', () => {
    mockApi(asCustomer());
    show(item('case_opened', { reasonCode: 'behaviour' }));
    expect(screen.getByText('A problem was reported: Bad behaviour')).toBeVisible();
    show(item('case_decided', { reasonCode: 'payment', outcome: 'still_owed', amount: '1500' }));
    expect(screen.getByText('Booking BK-2026-000001. Decision: Rs 1,500 still has to be paid.')).toBeVisible();
  });

  test('each new page has its page help', () => {
    for (const path of ['/bookings/b1', '/worker/jobs/w1']) {
      expect(pageHelpName(`${path}/problem`)).toBe('reportProblem');
      expect(pageHelpName(`${path}/cases/c1`)).toBe('casePage');
    }
  });

  test('three guides in the Help Centre', async () => {
    mockApi(asCustomer());
    renderAt('/help');
    for (const name of ['Report a problem', 'Answer a problem', 'What does the admin see?']) expect((await screen.findAllByText(name)).length).toBeGreaterThan(0);
  });
});

test('the words of the case screens never judge: no winner, no lie, no score', () => {
  const all = JSON.stringify([en.cases, en.help.field.cases, en.help.screen.reportProblem, en.help.screen.casePage]);
  expect(all).not.toMatch(/\b(true|false|lie|lying|liar|guilty|winner|smart|score)\b|%/i);
  expect(booking().code).toBe('BK-2026-000001');
});
