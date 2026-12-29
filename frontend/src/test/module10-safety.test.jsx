// Module 10: Emergency, "Send my place to my family", "Tell the admin" and the safety lists; and the lists that must agree with the server.
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FIRST_HELP as SERVER_HELP, SAFETY_ITEMS, SAFETY_SOURCES } from '../../../backend/config/safety.js';
import { NO_CODE_REASONS, PLACE_RESULTS, PROOFS, REPORT_KINDS, REPORT_REPLIES, REPORT_STATUSES } from '../../../backend/config/visits.js';
import { resetConnectivity } from '../features/app/connectivity';
import { familyLink, mobileIn } from '../features/visits/family';
import { resetSafetyMetaCache } from '../features/visits/useSafetyMeta';
import { FIRST_HELP, HELP_ICONS, IMPORTANT_ITEMS, ITEM_ICONS, NO_CODE_ICONS, PROOF_ICONS, REPORT_ICONS } from '../features/visits/visitText';
import en from '../i18n/dictionaries/en';
import ur from '../i18n/dictionaries/ur';
import latn from '../i18n/dictionaries/ur-Latn';
import { mockApi, PROFILE } from './mockApi';
import { asCustomer, asWorker, refused } from './module9Fixtures';
import { HERE, SAFETY, customerApi, forCustomer, forWorker, noInternet, phonePlace, workerApi } from './module10Fixtures';
import { renderAt } from './renderApp';

const press = (name) => userEvent.setup().click(screen.getByRole('button', { name }));
const choose = (name) => userEvent.setup().click(screen.getByRole('radio', { name }));
beforeEach(() => { window.localStorage.clear(); resetConnectivity(); resetSafetyMetaCache(); phonePlace(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('the lists of the website agree with the server', () => {
  test('important items, first help, reasons, proofs, kinds', () => {
    expect([...IMPORTANT_ITEMS].sort()).toEqual(SAFETY_ITEMS.filter((i) => i.important).map((i) => i.id).sort());
    expect([...FIRST_HELP]).toEqual(SERVER_HELP.map((h) => h.id));
    expect(Object.keys(HELP_ICONS).sort()).toEqual([...FIRST_HELP].sort());
    expect(Object.keys(ITEM_ICONS).sort()).toEqual(SAFETY_ITEMS.map((i) => i.id).sort());
    expect(Object.keys(NO_CODE_ICONS)).toEqual([...NO_CODE_REASONS]);
    expect(Object.keys(PROOF_ICONS)).toEqual([...PROOFS]);
    expect(Object.keys(REPORT_ICONS)).toEqual([...REPORT_KINDS]);
  });
  test.each([['English', en, /wrong/], ['Urdu', ur, /غلط/], ['Roman Urdu', latn, /ghalat/]])('every item, first help and answer has its text in %s', (_name, d, wrong) => {
    expect(Object.keys(d.safety.items).sort()).toEqual(SAFETY_ITEMS.map((i) => i.id).sort());
    expect(Object.keys(d.safety.help).sort()).toEqual([...FIRST_HELP].sort());
    expect(Object.keys(d.visits.place).sort()).toEqual([...PLACE_RESULTS].sort());
    expect(Object.keys(d.visits.flow.why)).toEqual([...NO_CODE_REASONS]);
    for (const group of [d.visits.report.reply, d.visits.admin.reply]) expect(Object.keys(group)).toEqual([...REPORT_REPLIES]);
    expect(Object.keys(d.visits.report.status)).toEqual([...REPORT_STATUSES]);
    for (const i of SAFETY_ITEMS) expect(SAFETY_SOURCES[i.source].title).toBeTruthy();
    // "far" never stands alone, and nobody is called a liar
    for (const text of [d.visits.place.far, d.visits.flow.result.far]) expect(text).toMatch(wrong);
    expect(JSON.stringify([d.visits, d.safety])).not.toMatch(/GPS|verified location|tracking|\bAI\b|artificial|live rescue|\bliar?\b|\blies\b|جھوٹ|jhoot/i);
  });
});

describe('/emergency', () => {
  test('without a login and without internet: three numbers to call and five cards of first help', async () => {
    mockApi({ 'GET /auth/session': noInternet });
    renderAt('/emergency');
    const numbers = within(await screen.findByTestId('emergency-numbers')).getAllByRole('link');
    expect(numbers.map((a) => a.getAttribute('href'))).toEqual(['tel:1122', 'tel:15', 'tel:1199']);
    expect(numbers.map((a) => a.textContent)).toEqual([expect.stringContaining('1122'), expect.stringContaining('15'), expect.stringContaining('1199')]);
    expect(screen.getAllByTestId('first-help')).toHaveLength(5);
    expect(screen.getByText('Short first advice, not training. In danger call first.')).toBeInTheDocument();
    expect(screen.queryByTestId('family')).toBeNull();
  });
  test('a worker sends his place to his family: from the phone into WhatsApp, never to our server', async () => {
    phonePlace(HERE);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const calls = mockApi(workerApi(forWorker()));
    renderAt('/worker/jobs/b1');
    await userEvent.setup().click(within(await screen.findByTestId('safety-card')).getByRole('link', { name: 'Emergency' })); // with the area of this job
    const box = await screen.findByTestId('family');
    expect(box).toHaveTextContent('Press Send in WhatsApp yourself.');
    await press('Send my place to my family');
    const link = await screen.findByRole('link', { name: 'Open WhatsApp' });
    const expected = `https://wa.me/923111111111?text=${encodeURIComponent('I need help.\nI am at work: G-9, Islamabad.\nMy place: https://www.google.com/maps?q=33.684422,73.047911')}`;
    expect(link).toHaveAttribute('href', expected);
    expect(open).toHaveBeenCalledWith(expected, '_blank', 'noopener');
    expect(JSON.stringify(calls)).not.toMatch(/33\.68|73\.04/);
  });
  test('no place: the text has the words only, and the page says so', async () => {
    phonePlace(1);
    vi.spyOn(window, 'open').mockReturnValue(null);
    mockApi(asWorker());
    renderAt('/emergency');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Send my place to my family' }));
    expect(await screen.findByRole('link', { name: 'Open WhatsApp' })).toHaveAttribute('href', `https://wa.me/923111111111?text=${encodeURIComponent('I need help.')}`);
    expect(screen.getByText('The phone gave no place. The text says only the area.')).toBeInTheDocument();
  });
  test('no number of the family in the profile: the way to the profile', async () => {
    mockApi(asWorker({ 'GET /workers/me': { status: 200, data: { ...PROFILE, emergencyContact: 'my brother' } } }));
    renderAt('/emergency');
    expect(await screen.findByRole('link', { name: 'Write the number in my profile' })).toHaveAttribute('href', '/worker/profile/edit?section=about');
    expect(screen.queryByRole('button', { name: 'Send my place to my family' })).toBeNull();
  });
  test.each([
    ['Brother 0300-1234567', '923001234567'], ['+92 300 1234567 (Ali)', '923001234567'], ['Ali 2: 00923001234567', '923001234567'], ['۰۳۰۰ ۱۲۳۴۵۶۷ بھائی', '923001234567'], ['042-35761999, 0311 1111111', '923111111111'],
    ['my brother', null], ['051-2345678', null], ['0300-12345678', null], ['', null], [undefined, null],
  ])('the mobile number in "%s"', (text, number) => { expect(mobileIn(text)).toBe(number); });
  test('the ready text without a job and without a place', () => {
    expect(familyLink((k) => k, { number: '923001234567' })).toBe('https://wa.me/923001234567?text=safety.emergency.familyText');
  });
});

describe('"Tell the admin"', () => {
  const REPORT = { _id: 'r1', code: 'SR-2026-000001', kind: 'threat', text: 'He shouted', at: '2026-12-28T09:00:00Z', status: 'open', closedAt: null, reply: null };
  test('four kinds, words that may stay empty, and what is said above it; a threat: 15 first, and the other person does not learn it', async () => {
    const calls = mockApi(customerApi(forCustomer(), { 'POST /bookings/b1/safety-reports': { status: 201, data: { booking: forCustomer({ safetyReports: [REPORT] }) } } }));
    renderAt('/bookings/b1/tell-admin');
    expect(await screen.findByText('An admin reads this later. It is not a rescue service. In danger call first.')).toBeInTheDocument();
    expect(within(screen.getByTestId('report-flow')).getAllByRole('radio')).toHaveLength(4);
    await press('Next');
    expect(await screen.findByText('Choose what has happened.')).toBeInTheDocument();
    await choose('Someone threatens or harasses me');
    expect(document.querySelector('a[href="tel:15"]')).toBeInTheDocument();
    await press('Next');
    expect(await screen.findByText('The other person does not learn about this.')).toBeInTheDocument();
    await userEvent.setup().type(screen.getByRole('textbox', { name: 'Do you want to say more?' }), 'He shouted');
    await press('Send to the admin');
    expect(await screen.findByRole('heading', { name: 'Sent to the admin. The number is SR-2026-000001.' })).toHaveFocus();
    expect(calls.filter((c) => c.key === 'POST /bookings/b1/safety-reports').map((c) => c.body)).toEqual([{ kind: 'threat', text: 'He shouted' }]);
  });
  test('?kind=danger is chosen already; a refusal is shown', async () => {
    mockApi(workerApi(forWorker(), { 'POST /bookings/b1/safety-reports': { status: 409, data: { code: 'SAFETY_REPORT_LIMIT', params: { max: 3 }, message: 'x' } } }));
    renderAt('/worker/jobs/b1/tell-admin?kind=danger');
    expect(await screen.findByText('The place is dangerous')).toBeInTheDocument();
    await press('Send to the admin');
    expect(await screen.findByText('You already have 3 open messages to the admin for this booking.')).toBeInTheDocument();
  });
  test('one\'s own messages with the answer of the admin are on the page of the booking', async () => {
    mockApi(customerApi(forCustomer({ safetyReports: [{ ...REPORT, status: 'closed', closedAt: '2026-12-28T10:00:00Z', reply: { code: 'contacted', note: 'We called you at 10.' } }] })));
    renderAt('/bookings/b1');
    const line = await screen.findByTestId('safety-report');
    expect(line).toHaveTextContent(/Someone threatens or harasses me.*SR-2026-000001.*Answered.*The admin says: We have contacted you\..*We called you at 10\./);
  });
  test('without a connection the emergency numbers are still one press away', async () => {
    mockApi(customerApi(forCustomer(), { 'GET /bookings/b1': noInternet }));
    renderAt('/bookings/b1/tell-admin');
    await waitFor(() => expect(within(document.querySelector('main')).getByRole('link', { name: 'Emergency' })).toHaveAttribute('href', '/emergency'));
  });
});

describe('/safety', () => {
  test('a trade -> its list, the important ones marked, every sentence with its source; a skill with its own list', async () => {
    mockApi(asCustomer({ 'GET /meta/safety': { status: 200, data: SAFETY } }));
    renderAt('/safety');
    await userEvent.setup().click(await screen.findByRole('radio', { name: 'Plumbing & Sanitary' }));
    expect(await screen.findByRole('heading', { name: 'For this work: Geyser installation' })).toBeInTheDocument();
    const items = screen.getAllByTestId('safety-item');
    expect(items).toHaveLength(SAFETY.trades.plumbing_sanitary.length + SAFETY.skills.plumb_geyser.length);
    expect(items[0]).toHaveTextContent(/Important: do not start without it.*I do not go into a closed tank.*Source: HSE, Managing confined spaces/);
    expect(items[1]).not.toHaveTextContent('Important');
    expect(screen.getByText(/They are not training\..*28 December 2026/)).toBeInTheDocument();
  });
  test('no connection: said, and asked again later', async () => {
    mockApi({ 'GET /meta/safety': refused(500, 'SERVER_ERROR') });
    renderAt('/safety');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
