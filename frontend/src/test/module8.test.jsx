// Module 8 screens for the two people and for everybody with a receipt: the agree and offer windows (every
// line, one 🔊 for everything), the agreement card, the photos of the work, the work record page in every state, the
// receipt (a link after "#", a WhatsApp text without personal data) and "Check a receipt" with its four answers.
// Synthetic test data only; the API is answered from a table (mockApi).
import { afterEach, beforeAll, beforeEach, describe, test, expect, vi } from 'vitest';
import { act, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { mockApi, me, onboarding, PROFILE } from './mockApi';
import { renderAt } from './renderApp';
import { VOICES, installSpeech, uninstallSpeech } from './speechMocks';
import { LanguageProvider } from '../i18n';
import { createTranslator, lookup } from '../i18n/translate';
import en from '../i18n/dictionaries/en';
import ur from '../i18n/dictionaries/ur';
import urLatn from '../i18n/dictionaries/ur-Latn';
import { ToastProvider } from '../components/ui';
import NotificationItem from '../features/notifications/NotificationItem';
import { notificationLink, notificationTextKey, notificationTone } from '../features/notifications/notificationText';
import { play } from '../features/assist/audio';
import { pageHelpName } from '../features/assist/pageHelp';
import { problemWords, receiptFrom, receiptLink, stepTitle, whatsappLink } from '../features/record/recordText';

const t = createTranslator('en', en, en);
const CODE = 'DLM-2026-000077';
const RECEIPT = `BK-2026-000001.4.44444444444444444444.9.BBBBBBBBBBBBBBBBBBBB.0a1b2c3d.${'c2ln'.repeat(21)}AA`;
const PRICE = (extra = {}) => ({ amount: 2500, unit: 'job', quantity: 1, total: 2500, duration: 'few_hours', materials: 'customer_buys', advance: 0, paymentTiming: 'after_work', paymentMethod: 'cash', visitCharge: null, extraWork: 'new_price_first', note: '', ...extra });
const AGREED = { ...PRICE(), version: 1, agreedAt: '2026-12-20T10:00:00.000Z' };
const PARTS = {
  people: { customer: { name: 'Sara K.' }, worker: { name: 'Bilal Ahmed', workerId: CODE } },
  work: { skillId: 'elec_wiring', skillName: 'House wiring', category: 'electrical_solar', taskType: null, jobCode: null, description: '' },
  when: { day: '2026-12-22', slot: 'morning', duration: 'few_hours' },
  place: { city: 'Islamabad', area: 'G-9' },
  price: { amount: 2500, unit: 'job', quantity: 1, total: 2500, advance: 0 },
  conditions: { materials: 'customer_buys', paymentTiming: 'after_work', paymentMethod: 'cash', visitCharge: null, extraWork: 'new_price_first', note: '' },
};
const AGREEMENT = (extra = {}) => ({ version: 1, agreedAt: '2026-12-20T10:00:00.000Z', offeredBy: 'customer', agreedBy: 'worker', sealedAt: '2026-12-20T10:00:01.000Z', ...PARTS, ...extra });
const PHOTO = (extra = {}) => ({
  _id: 'p1', by: 'worker', stage: 'before', status: 'kept', at: '2026-12-22T05:00:00.000Z', width: 640, height: 480, removedAt: null, removedBy: null, removeReason: null,
  report: null, canSee: true, canDelete: false, canReport: true, ...extra,
});
const SUMMARY = { agreedTotal: 2500, confirmedPaid: 0, awaiting: 0, disputed: 0, balance: 2500, materials: { confirmed: 0, awaiting: 0, disputed: 0 }, records: 0, state: 'not_paid' };
const booking = (extra = {}) => ({
  _id: 'b1', code: 'BK-2026-000001', status: 'accepted', skillId: 'elec_wiring', skillName: 'House wiring', category: 'electrical_solar', preferredDate: '2026-12-22',
  timeSlot: 'morning', city: 'Islamabad', area: 'G-9', description: '', worker: { name: 'Bilal Ahmed', workerIdCode: CODE }, customer: { name: 'Sara K.' },
  actions: [], timeline: [], dispute: null, review: null, contact: null, noShow: {}, createdAt: '2026-12-20T09:00:00Z', region: 'ICT',
  terms: { status: 'agreed', version: 1, proposedBy: 'customer', current: AGREED, agreed: AGREED }, termsHistory: [], payments: [], paymentSummary: SUMMARY, termsChecks: [],
  wageReference: null, termsActions: [], paymentActions: { record: false, respond: [] },
  agreement: AGREEMENT(), workPhotos: [], photoActions: { before: { add: true, left: 3 }, after: { add: true, left: 3 } }, record: { entries: 2, photoKeepDays: 180 }, ...extra,
});
const TERMS_META = {
  units: ['job', 'day', 'hour'], durations: ['few_hours'], categoryConditions: { electrical_solar: ['price', 'materials', 'advance', 'paymentTiming', 'paymentMethod'] },
  defaultConditions: ['price'], categoryNotes: {}, limits: { amountMin: 100, amountMax: 5000000, quantityMax: { job: 1, day: 60, hour: 200 } },
};
const base = { 'GET /notifications/unread-count': { status: 200, data: { unread: 0 } }, 'GET /meta/work-terms': { status: 200, data: TERMS_META }, 'POST /prices/check': { status: 200, data: { checks: [], wageReference: null } } };
const asWorker = (extra = {}) => ({
  'GET /auth/me': me('worker', { _id: 'w1' }), 'GET /workers/me/onboarding': onboarding({ about: true, work: true, skills: true }, '2026-11-09T10:00:00Z'), 'GET /workers/me': { status: 200, data: PROFILE }, ...base, ...extra,
});
const asCustomer = (extra = {}) => ({ 'GET /auth/me': me('customer', { _id: 'c1' }), ...base, ...extra });
const detail = (extra) => ({ 'GET /bookings/b1': { status: 200, data: { booking: booking(extra) } } });

// GET /bookings/:id/record
const CODES = ['1111-1111-1111-1111-1111', '2222-2222-2222-2222-2222', '3333-3333-3333-3333-3333', '4444-4444-4444-4444-4444'];
const entry = (n, key, kind, content, extra = {}) => ({ n, key, kind, eventAt: `2026-12-2${n - 1}T10:00:00.000Z`, sealedAt: `2026-12-2${n - 1}T10:00:01.000Z`, sealed: true, code: CODES[n - 1], content, ...extra });
const ENTRIES = [
  entry(1, 'offer:1', 'offer', { price: PARTS.price, conditions: PARTS.conditions, step: { by: 'customer', at: '2026-12-20T10:00:00.000Z' } }),
  entry(2, 'agreement:1', 'agreement', { ...PARTS, consent: { version: 1, offeredBy: 'customer', offeredAt: '2026-12-20T10:00:00.000Z', agreedBy: 'worker', agreedAt: '2026-12-21T10:00:00.000Z' } }),
  entry(3, 'photo_added:p1', 'photo_added', { photo: { stage: 'before', by: 'worker', at: '2026-12-22T10:00:00.000Z', reason: null } }),
  entry(4, 'payment:x1:confirmed', 'payment', { payment: { kind: 'final', amount: 2500, method: 'cash', paidOn: '2026-12-22', recordedBy: 'customer', answer: 'confirmed', answeredAt: '2026-12-23T10:00:00.000Z', reason: null } }),
];
const CHECK = (extra = {}) => ({ at: '2026-12-26T10:00:00.000Z', state: 'sealed', problems: [], waiting: [], before: [], ...extra });
const RECORD = (extra = {}) => ({
  code: 'BK-2026-000001', booking: { _id: 'b1', status: 'completed', skillId: 'elec_wiring', skillName: 'House wiring', preferredDate: '2026-12-22' }, startedAt: '2026-12-01T00:00:00.000Z',
  entries: ENTRIES, photos: [PHOTO({ canReport: false })], payments: [{ _id: 'x1', kind: 'final', amount: 2500, method: 'cash', paidOn: '2026-12-22', recordedBy: 'customer', status: 'confirmed', respondedAt: '2026-12-23T10:00:00.000Z', disputeReason: null }],
  check: CHECK(), receipt: { text: RECEIPT, n: 4, code: CODES[3] }, ...extra,
});
const recordRoute = (extra) => ({ 'GET /bookings/b1/record': { status: 200, data: { record: RECORD(extra) } } });
const jpeg = (name = 'work.jpg') => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], name, { type: 'image/jpeg' });

// The pages are loaded on demand: load them once here, so that a busy computer does not make the first test of a page too slow.
beforeAll(() => Promise.all([import('../pages/booking/BookingDetail'), import('../pages/customer/RequestWorker'), import('../pages/record/WorkRecord'), import('../pages/public/CheckReceipt'), import('../pages/public/HelpCentre')]));
beforeEach(() => { URL.createObjectURL = () => 'blob:preview'; URL.revokeObjectURL = () => {}; });
afterEach(() => { uninstallSpeech(); vi.restoreAllMocks(); delete navigator.share; });

describe('words and links (recordText.js)', () => {
  test('the receipt stands after "#", and it is found again in a link, in a whole WhatsApp message and as plain text', () => {
    const link = receiptLink('https://example.test', RECEIPT);
    expect(link).toBe(`https://example.test/check#r=${RECEIPT}`);
    expect(new URL(link).pathname + new URL(link).search).toBe('/check'); // nothing of the receipt reaches a server log
    for (const text of [link, `#r=${RECEIPT}`, ` ${RECEIPT}\n`, `Receipt for work record BK-2026-000001. Open this link to check it: ${link}.`, `https://example.test/check#r=${encodeURIComponent(RECEIPT)}`]) expect(receiptFrom(text), text).toBe(RECEIPT);
    expect(receiptFrom('https://example.test/check')).toBe('');
    expect(receiptFrom('   ')).toBe('');
    expect(whatsappLink('a b: c')).toBe('https://wa.me/?text=a%20b%3A%20c');
  });

  test('a problem is named in plain words, with its step; the same words are never said twice', () => {
    const words = (problems) => problemWords(t, problems);
    expect(words([{ code: 'booking_differs', n: 2, key: 'agreement:1', part: 'price' }])).toBe('the price (step 2)');
    expect(words([{ code: 'part_changed', n: 2, key: 'agreement:1', part: 'price' }, { code: 'booking_differs', n: 2, key: 'agreement:1', part: 'price' }, { code: 'entry_changed', n: 3, key: 'closed' }])).toBe('the price (step 2), the record itself (step 3)');
    expect(words([{ code: 'photo_missing', n: 3, key: 'photo_added:p1' }])).toBe('a photo (step 3)');
    expect(words([{ code: 'booking_missing' }])).toBe('the whole booking');
    expect(words([{ code: 'step_not_recorded', key: 'agreement:2' }])).toBe('a price was agreed');
    expect(words([{ code: 'entry_changed', n: null, key: null }])).toBe('the record itself');
    expect(words([{ code: 'something_new', part: 'nobody_knows' }])).toBe('the record itself');
    expect(words(Array.from({ length: 9 }, (_, i) => ({ code: 'entry_changed', n: i + 1, key: 'closed' }))).split(', ')).toHaveLength(6); // five and "…"
  });

  test('every step has a sentence, also when somebody damaged its content', () => {
    expect(ENTRIES.map((e) => stepTitle(t, e))).toEqual(['Price offered by the customer', 'Price agreed, version 1', 'Photo from before the work, added by the worker', 'Payment confirmed']);
    expect(stepTitle(t, { kind: 'work_done', content: { step: { by: 'worker' } } })).toBe('The worker pressed "Work done"');
    expect(stepTitle(t, { kind: 'payment', content: {} })).toBe('Answer to a payment');
    expect(stepTitle(t, { kind: 'offer', content: {} })).toBe('a price was offered');
    expect(stepTitle(t, { kind: 'nonsense', n: 7, content: null })).toBe('Step 7');
  });
});

describe('the windows before "Agree" and "Send"', () => {
  const waitingOffer = { terms: { status: 'proposed', version: 1, proposedBy: 'customer', current: PRICE({ note: 'Bring a ladder.' }), agreed: null }, termsActions: ['agree_terms', 'propose_terms'], agreement: null };

  test('Agree: the work, the day, the time and the place above the price; one button reads everything; "not legal advice" below', async () => {
    const synth = installSpeech({ voices: [VOICES.en] });
    mockApi(asWorker(detail(waitingOffer)));
    renderAt('/worker/jobs/b1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Agree' }));
    const dialog = await screen.findByRole('dialog', { name: 'Agree to this price?' });
    const lines = within(dialog).getByTestId('agreement-lines');
    for (const text of ['House wiring', 'Tuesday', 'December', 'Morning (9 am)', 'G-9', 'Islamabad']) expect(lines).toHaveTextContent(text);
    expect(within(dialog).getByTestId('agree-read-back')).toHaveTextContent('You agree to: Rs 2,500 for the whole job. The work takes a few hours. The customer buys the materials. No advance. Payment in cash, after the work.');
    expect(within(dialog).getByText('This is a record of what you both agreed in the app. It is not legal advice.')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('button', { name: /Hear|Listen/ })).toHaveLength(1);
    await user.click(within(dialog).getByRole('button', { name: 'Hear everything' }));
    await waitFor(() => expect(synth.last?.text).toMatch(/^The work: House wiring, .*Tuesday.*, Morning \(9 am\)\. The place: G-9, Islamabad\. You agree to: 2,500 rupees for the whole job\..*The customer buys the materials\..*Payment in cash, after the work\. Note: Bring a ladder\.$/));
  });

  // A worker who cannot read must hear all of what is agreed: the customer's own words are part of it.
  const WORDS = 'The socket in the hall is loose.';
  const openAgree = async (extra = {}) => {
    mockApi(asWorker(detail({ ...waitingOffer, description: WORDS, ...extra })));
    const page = renderAt('/worker/jobs/b1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Agree' }));
    const dialog = await screen.findByRole('dialog', { name: 'Agree to this price?' });
    return { page, user, dialog, hear: within(dialog).getByRole('button', { name: 'Hear everything' }) };
  };

  test('Agree: "Hear everything" reads the whole sentence and then the words of the customer', async () => {
    const synth = installSpeech({ voices: [VOICES.en] });
    const { user, hear } = await openAgree();
    await user.click(hear);
    await waitFor(() => expect(synth.spoken).toHaveLength(1));
    expect(synth.spoken[0].text).toMatch(/^The work: House wiring, .*Note: Bring a ladder\.$/);
    act(() => synth.finish());
    await waitFor(() => expect(synth.spoken).toHaveLength(2));
    expect(synth.spoken[1].text).toBe(`Written: ${WORDS}`);
    expect(hear).toHaveAttribute('aria-pressed', 'true');
    act(() => synth.finish());
    await waitFor(() => expect(hear).toHaveAttribute('aria-pressed', 'false'));
    expect(synth.spoken).toHaveLength(2);
  });

  test('Agree: words in Urdu letters are read by an Urdu voice; without one, a line says so', async () => {
    const urdu = 'ہال کا ساکٹ ڈھیلا ہے۔';
    let synth = installSpeech({ voices: [VOICES.en, VOICES.ur] });
    const first = await openAgree({ description: urdu });
    await first.user.click(first.hear);
    await waitFor(() => expect(synth.spoken).toHaveLength(1));
    act(() => synth.finish());
    await waitFor(() => expect(synth.spoken).toHaveLength(2));
    expect(synth.last.voice.lang).toBe('ur-PK');
    expect(synth.last.text).toContain(urdu);
    act(() => synth.finish());
    first.page.unmount();

    synth = installSpeech({ voices: [VOICES.en] });
    const second = await openAgree({ description: urdu });
    await second.user.click(second.hear);
    await waitFor(() => expect(synth.spoken).toHaveLength(1));
    expect(within(second.dialog).queryByText(/has no voice for this language/)).toBeNull();
    act(() => synth.finish());
    expect(await within(second.dialog).findByText(/has no voice for this language/)).toBeInTheDocument();
    expect(synth.spoken).toHaveLength(1);
  });

  test.each([
    ['pressed again', async ({ user, hear }) => user.click(hear)],
    ['the window was closed', async ({ user, dialog }) => user.click(within(dialog).getByRole('button', { name: 'Cancel' }))],
    ['another sound started', async () => act(() => play({ id: 'other', text: 'Something else', lang: 'en' }))],
  ])('Agree: the words are not read when the sentence did not end by itself (%s)', async (_, stop) => {
    const synth = installSpeech({ voices: [VOICES.en] });
    const opened = await openAgree();
    await opened.user.click(opened.hear);
    await waitFor(() => expect(synth.spoken).toHaveLength(1));
    await stop(opened);
    act(() => synth.spoken[0].onend?.()); // a browser also reports the end of a sentence that was stopped
    await act(() => new Promise((done) => { setTimeout(done, 60); }));
    expect(synth.spoken.map((u) => u.text).filter((text) => text.includes(WORDS))).toEqual([]);
  });

  test('the same in the window before a price is sent and on the work record: what is shown is also read', async () => {
    let synth = installSpeech({ voices: [VOICES.en] });
    const user = userEvent.setup();
    mockApi(asWorker(detail({ termsActions: ['propose_terms'], description: WORDS })));
    const page = renderAt('/worker/jobs/b1');
    await user.click(await screen.findByRole('button', { name: 'Propose a change' }));
    await user.click(await screen.findByRole('button', { name: 'Check and send' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Is this right?' })).getByRole('button', { name: 'Listen' }));
    await waitFor(() => expect(synth.spoken).toHaveLength(1));
    act(() => synth.finish());
    await waitFor(() => expect(synth.last.text).toBe(`Written: ${WORDS}`));
    act(() => synth.finish());
    page.unmount();

    synth = installSpeech({ voices: [VOICES.en] });
    const content = { ...ENTRIES[1].content, work: { ...PARTS.work, description: WORDS } };
    mockApi(asWorker(recordRoute({ entries: [{ ...ENTRIES[1], content }] })));
    renderAt('/worker/jobs/b1/record');
    await user.click(within(await screen.findByRole('region', { name: 'What you both agreed' })).getByRole('button', { name: 'Hear everything' }));
    await waitFor(() => expect(synth.spoken).toHaveLength(1));
    act(() => synth.finish());
    await waitFor(() => expect(synth.last.text).toBe(`Written: ${WORDS}`));
  });

  test('Send a price: the same lines, "sending means yes", and the version that stays valid until then', async () => {
    const synth = installSpeech({ voices: [VOICES.en] });
    const calls = mockApi(asCustomer({ ...detail({ termsActions: ['propose_terms'] }), 'POST /bookings/b1/terms': { status: 200, data: { booking: booking() } } }));
    renderAt('/bookings/b1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Propose a change' }));
    await user.click(await screen.findByRole('button', { name: 'Check and send' }));
    const dialog = await screen.findByRole('dialog', { name: 'Is this right?' });
    expect(within(dialog).getByTestId('agreement-lines')).toHaveTextContent('House wiring');
    expect(within(dialog).getByText('Sending this means you agree. When the other person agrees too, it is settled.')).toBeInTheDocument();
    expect(within(dialog).getByText('Version 1 stays valid until the change is agreed.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Listen' }));
    await waitFor(() => expect(synth.last?.text).toMatch(/^The work: House wiring, .*The place: G-9, Islamabad\. You propose: 2,500 rupees for the whole job\./));
    expect(calls.some((c) => c.key === 'POST /bookings/b1/terms')).toBe(false);
  });

  test('a request with an offer: the lines appear once a price is written, and say that sending means yes', async () => {
    const WORKER = { workerIdCode: CODE, user: { name: 'Bilal Ahmed' }, occupation: 'Electrician', category: 'electrical_solar', city: 'Islamabad', availability: 'Available', skills: [{ skillId: 'elec_wiring', name: 'House wiring', category: 'electrical_solar' }], workHistory: [] };
    mockApi(asCustomer({ [`GET /workers/${CODE}`]: { status: 200, data: WORKER } }));
    renderAt(`/workers/${CODE}/request`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Offer a price' }));
    expect(screen.queryByTestId('offer-read-back')).toBeNull();
    await user.type(screen.getByRole('textbox', { name: 'Price for the whole job' }), '3000');
    const box = await screen.findByTestId('offer-read-back');
    expect(box).toHaveTextContent('House wiring');
    expect(box).toHaveTextContent('Tomorrow');
    expect(within(box).getByTestId('agreement-lines')).toHaveTextContent('Islamabad');
    expect(box).toHaveTextContent('You propose: Rs 3,000 for the whole job.');
    expect(box).toHaveTextContent('Sending this means you agree. When the other person agrees too, it is settled.');
    await user.type(screen.getByLabelText(/^Area or sector/), 'G-9 Markaz');
    expect(within(box).getByTestId('agreement-lines')).toHaveTextContent('G-9 Markaz, Islamabad');
    await user.click(screen.getByRole('button', { name: 'No offer now' }));
    expect(screen.queryByTestId('offer-read-back')).toBeNull(); // without a price the page is as before
  });
});

describe('the agreement card on the booking page', () => {
  const open = async (extra, routes = asCustomer, path = '/bookings/b1') => {
    mockApi(routes(detail(extra)));
    renderAt(path);
    return screen.findByTestId('agreement-card');
  };
  test.each([['customer', asCustomer, '/bookings/b1'], ['worker', asWorker, '/worker/jobs/b1']])('%s: version, date, the seal and the link to the record', async (_who, routes, path) => {
    const card = await open({}, routes, path);
    expect(card).toHaveTextContent('What you both agreed');
    expect(card).toHaveTextContent('Version 1, agreed on 20 December 2026');
    expect(within(card).getByTestId('seal-line')).toHaveTextContent('Sealed on');
    expect(within(card).getByRole('link', { name: 'Open the work record' })).toHaveAttribute('href', `${path}/record`);
    expect(screen.getByTestId('terms-summary')).toContainElement(card);
  });
  test('nothing agreed yet; a change that waits; a seal that is being added; a step without a seal', async () => {
    let card = await open({ agreement: null, record: { entries: 0, photoKeepDays: 180 }, terms: { status: 'none', version: 0, current: null, agreed: null } });
    expect(card).toHaveTextContent('Nothing agreed yet. When you both agree a price, it is written here.');
    document.body.innerHTML = '';
    card = await open({ terms: { status: 'proposed', version: 2, proposedBy: 'worker', current: PRICE({ amount: 3000, total: 3000 }), agreed: AGREED } });
    expect(card).toHaveTextContent('Version 1 stays valid until the change is agreed.');
    document.body.innerHTML = '';
    card = await open({ agreement: AGREEMENT({ agreedAt: new Date().toISOString(), sealedAt: null }) });
    expect(within(card).getByTestId('seal-line')).toHaveTextContent('The seal is being added. Look again in a minute.');
    document.body.innerHTML = '';
    card = await open({ agreement: AGREEMENT({ sealedAt: null }) });
    expect(within(card).getByTestId('seal-line')).toHaveTextContent('No seal');
  });
  test('a closed booking without a price: nothing was agreed in the app', async () => {
    const card = await open({ status: 'completed', agreement: null, terms: { status: 'none', version: 0, current: null, agreed: null } });
    expect(card).toHaveTextContent('No price was agreed in the app for this work.');
  });
});

describe('photos of the work', () => {
  const open = async (extra, routes = {}) => {
    const calls = mockApi(asWorker({ ...detail(extra), ...routes }));
    renderAt('/worker/jobs/b1');
    return { calls, card: await screen.findByTestId('photos-card'), user: userEvent.setup() };
  };

  test('before and after, who added each photo, how many are left, and how long photos are kept', async () => {
    const { card } = await open({ workPhotos: [PHOTO(), PHOTO({ _id: 'p2', by: 'customer', stage: 'after' })], photoActions: { before: { add: true, left: 2 }, after: { add: false, left: 0 } } });
    const before = within(card).getByRole('region', { name: 'Before the work' });
    const after = within(card).getByRole('region', { name: 'After the work' });
    expect(within(before).getByRole('img', { name: 'Before the work: photo 1, added by the worker' })).toHaveAttribute('src', expect.stringMatching(/\/bookings\/b1\/photos\/p1\/file$/));
    expect(before).toHaveTextContent('Added by you');
    expect(before).toHaveTextContent('You can add 2 more photos here.');
    expect(after).toHaveTextContent('Added by the customer');
    expect(within(after).queryByRole('button', { name: /Add a photo/ })).toBeNull();
    expect(card).toHaveTextContent('You choose whether to add photos. They help if there is a question later.');
    expect(card).toHaveTextContent('Photos are deleted 180 days after the booking closes.');
  });

  test('no card when nothing can be added and there is no photo (a request, an old booking)', async () => {
    mockApi(asWorker(detail({ status: 'completed', photoActions: { before: { add: false, left: 0 }, after: { add: false, left: 0 } } })));
    renderAt('/worker/jobs/b1');
    await screen.findByTestId('terms-summary');
    expect(screen.queryByTestId('photos-card')).toBeNull();
  });

  test('adding the first photo: the privacy words, one tick, then the upload; the next photo needs no tick', async () => {
    const added = [PHOTO({ canDelete: true })];
    const { calls, card, user } = await open({}, { 'POST /bookings/b1/photos': { status: 201, data: { booking: booking({ workPhotos: added, photoActions: { before: { add: true, left: 2 }, after: { add: true, left: 3 } } }) } } });
    await user.click(within(card).getByRole('button', { name: 'Add a photo: Before the work' }));
    let dialog = await screen.findByRole('dialog', { name: 'Before the work' });
    expect(dialog).toHaveTextContent('Show only the work: no faces, no papers, no number plates. The other person will see this photo. An admin sees it only if there is a dispute or a report.');
    await user.click(within(dialog).getByRole('button', { name: 'Save the photo' }));
    expect(dialog).toHaveTextContent('Please choose a photo first.');
    expect(dialog).toHaveTextContent('Please read the text and tick the box.');
    expect(calls.some((c) => c.key === 'POST /bookings/b1/photos')).toBe(false);
    await user.upload(within(dialog).getByLabelText(/^Photo/, { selector: 'input' }), jpeg());
    await user.click(within(dialog).getByRole('checkbox', { name: 'I agree' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save the photo' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /bookings/b1/photos')?.body).toMatchObject({ stage: 'before', consent: 'true' }));
    expect(calls.find((c) => c.key === 'POST /bookings/b1/photos').body.image).toBeInstanceOf(File);
    expect(await within(screen.getByTestId('photos-card')).findByRole('img', { name: /photo 1/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add a photo: After the work' }));
    dialog = await screen.findByRole('dialog', { name: 'After the work' });
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    expect(dialog).toHaveTextContent('Show only the work');
  });

  test('the server\'s answer is shown in the window (the same photo twice), and nothing is lost', async () => {
    const { card, user } = await open({ workPhotos: [PHOTO()] }, { 'POST /bookings/b1/photos': { status: 409, data: { code: 'WORK_PHOTO_DUPLICATE', message: 'x' } } });
    await user.click(within(card).getByRole('button', { name: 'Add a photo: After the work' }));
    const dialog = await screen.findByRole('dialog', { name: 'After the work' });
    await user.upload(within(dialog).getByLabelText(/^Photo/, { selector: 'input' }), jpeg());
    await user.click(within(dialog).getByRole('button', { name: 'Save the photo' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('This photo is already in this booking.');
  });

  test('open large, delete an own photo, report a photo of the other person with a picture card', async () => {
    const photos = [PHOTO({ canDelete: true }), PHOTO({ _id: 'p2', by: 'customer' })];
    const { calls, card, user } = await open({ workPhotos: photos }, {
      'DELETE /bookings/b1/photos/p1': { status: 200, data: { booking: booking({ workPhotos: [PHOTO({ status: 'removed', canSee: false, canReport: false, removedAt: '2026-12-22T06:00:00.000Z', removedBy: 'worker', removeReason: 'own' }), photos[1]] }) } },
      'POST /bookings/b1/photos/p2/report': { status: 200, data: { booking: booking({ workPhotos: [PHOTO({ _id: 'p2', by: 'customer', canReport: false, report: { status: 'waiting', mine: true } })] }) } },
    });
    await user.click(within(card).getByRole('button', { name: 'See it large: Before the work: photo 1, added by the worker' }));
    const large = await screen.findByRole('dialog', { name: 'Before the work' });
    expect(within(large).getByRole('img', { name: 'Before the work: photo 1, added by the worker' })).toBeInTheDocument();
    await user.click(within(large).getByRole('button', { name: 'Close' }));
    expect(within(card).getAllByRole('button', { name: /^Report this photo/ })).toHaveLength(1); // an own photo that can be deleted is not reported
    await user.click(within(card).getByRole('button', { name: /^Delete this photo/ }));
    const sure = await screen.findByRole('dialog', { name: 'Delete this photo' });
    expect(sure).toHaveTextContent('The record will say that a photo was removed.');
    await user.click(within(sure).getByRole('button', { name: 'Delete this photo' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'DELETE /bookings/b1/photos/p1')).toBe(true));
    await waitFor(() => expect(screen.getByTestId('photos-card')).toHaveTextContent('Photo removed on 22-Dec-2026'));
    expect(screen.getByTestId('photos-card')).toHaveTextContent('The worker removed it.');
    await user.click(screen.getByRole('button', { name: /^Report this photo/ }));
    const report = await screen.findByRole('dialog', { name: 'Report this photo' });
    await user.click(within(report).getByRole('button', { name: 'Send the report' }));
    expect(await within(report).findByRole('alert')).toHaveTextContent('Choose what is wrong with the photo.');
    await user.click(within(report).getByRole('radio', { name: 'A person can be seen' }));
    await user.click(within(report).getByRole('button', { name: 'Send the report' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /bookings/b1/photos/p2/report')?.body).toEqual({ reason: 'person_visible' }));
    await waitFor(() => expect(screen.getByTestId('photos-card')).toHaveTextContent('This photo was reported. An admin will look at it.'));
  });

  test('a removed photo and a photo whose time was over leave a line, never a picture', async () => {
    const gone = { canSee: false, canReport: false };
    const { card } = await open({ status: 'completed', photoActions: { before: { add: false, left: 0 }, after: { add: false, left: 0 } }, workPhotos: [
      PHOTO({ ...gone, status: 'removed', removedAt: '2026-12-23T06:00:00.000Z', removedBy: 'admin', removeReason: 'person_visible' }), PHOTO({ ...gone, _id: 'p2', stage: 'after', status: 'expired', removedAt: '2027-06-20T06:00:00.000Z', removeReason: 'time_over' }),
    ] });
    expect(within(card).queryByRole('img', { name: /photo/ })).toBeNull();
    expect(card).toHaveTextContent('Photo removed on 23-Dec-2026');
    expect(card).toHaveTextContent('An admin removed it after a report.');
    expect(card).toHaveTextContent('A person can be seen');
    expect(card).toHaveTextContent('Photo deleted on 20-Jun-2027, because its time was over');
  });
});

describe('the work record page', () => {
  test.each([['customer', asCustomer, '/bookings/b1/record'], ['worker', asWorker, '/worker/jobs/b1/record']])('%s: what was agreed, photos, payments, every step with its code, the check and the receipt', async (_who, routes, path) => {
    const synth = installSpeech({ voices: [VOICES.en] });
    mockApi(routes(recordRoute()));
    renderAt(path);
    expect(await screen.findByRole('heading', { level: 1, name: 'Work record' })).toBeInTheDocument();
    const check = await screen.findByTestId('record-check');
    expect(check).toHaveAttribute('data-state', 'sealed');
    expect(check).toHaveTextContent('Checked now: nothing was changed after the seal.');
    const agreed = screen.getByRole('region', { name: 'What you both agreed' });
    for (const text of ['Version 1, agreed on 21 December 2026', 'Worker: Bilal Ahmed. Customer: Sara K.', 'House wiring', 'G-9, Islamabad', 'Rs 2,500 for the whole job', 'The customer buys the materials.', 'Offered by the customer, agreed by the worker.', 'It is not legal advice.']) expect(agreed).toHaveTextContent(text);
    expect(agreed).not.toHaveTextContent('..'); // "Sara K." ends with a full stop and so does the sentence: only one
    expect(screen.getByRole('region', { name: 'Photos of the work' })).toHaveTextContent('Added by the worker');
    expect(screen.getByRole('region', { name: 'Payments' })).toHaveTextContent(/Rs 2,500.*Confirmed/);
    const steps = within(screen.getByRole('region', { name: 'Every step' })).getAllByRole('listitem');
    expect(steps).toHaveLength(4);
    expect(steps[1]).toHaveTextContent(/Step 2.*Price agreed, version 1.*Code: 2222-2222-2222-2222-2222/);
    // the code stands in its own left-to-right element: next to an Urdu word the browser would move its first digits to the other side
    expect(within(steps[1]).getByText('2222-2222-2222-2222-2222')).toHaveAttribute('dir', 'ltr');
    expect(steps[3]).toHaveTextContent('Payment confirmed');
    const user = userEvent.setup();
    await user.click(within(agreed).getByRole('button', { name: 'Hear everything' }));
    await waitFor(() => expect(synth.last?.text).toMatch(/^The work: House wiring, .*You both agreed: 2,500 rupees for the whole job\./));
    expect(screen.getByRole('link', { name: 'Back to the booking' })).toHaveAttribute('href', path.replace('/record', ''));
  });

  test('the receipt: the WhatsApp text holds only the booking number and the link; copy, share and print work; the paper codes are there', async () => {
    mockApi(asCustomer(recordRoute()));
    navigator.share = vi.fn(() => Promise.resolve());
    window.print = vi.fn();
    renderAt('/bookings/b1/record');
    const box = await screen.findByRole('region', { name: 'Your receipt' });
    const link = `${window.location.origin}/check#r=${RECEIPT}`;
    const wa = within(box).getByRole('link', { name: 'Send on WhatsApp' });
    expect(wa.href.startsWith('https://wa.me/?text=')).toBe(true);
    const text = new URL(wa.href).searchParams.get('text');
    expect(text).toBe(`Receipt for work record BK-2026-000001. Open this link to check it: ${link}`);
    expect(text).not.toMatch(/Sara|Bilal|2,?500|wiring|G-9|Islamabad/);
    expect(wa).toHaveAttribute('rel', expect.stringContaining('noreferrer'));
    const user = userEvent.setup();
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await user.click(within(box).getByRole('button', { name: 'Copy the link' }));
    expect(writeText).toHaveBeenCalledWith(link);
    expect(await screen.findByText('Link copied')).toBeInTheDocument();
    await user.click(within(box).getByRole('button', { name: 'Share the link' }));
    expect(navigator.share).toHaveBeenCalledWith({ title: 'Your receipt', text });
    await user.click(screen.getByRole('button', { name: 'Print or save' }));
    expect(window.print).toHaveBeenCalled();
    const paper = within(box).getByTestId('receipt-paper');
    for (const part of ['BK-2026-000001', 'Step number', '4', '4444-4444-4444-4444-4444', '/check']) expect(paper).toHaveTextContent(part);
  });

  test('when the link cannot be copied it is written on the page', async () => {
    mockApi(asCustomer(recordRoute()));
    renderAt('/bookings/b1/record');
    const box = await screen.findByRole('region', { name: 'Your receipt' });
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('blocked')) }, configurable: true });
    await user.click(within(box).getByRole('button', { name: 'Copy the link' }));
    expect(await within(box).findByText(/The link could not be copied/)).toBeInTheDocument();
    expect(within(box).getByTestId('receipt-link')).toHaveTextContent(`/check#r=${RECEIPT}`);
    expect(within(box).queryByRole('button', { name: 'Share the link' })).toBeNull(); // this browser has no share window
  });

  const states = [
    ['changed', { state: 'changed', problems: [{ code: 'booking_differs', n: 2, key: 'agreement:1', part: 'price' }] }, 'Something was changed after the seal: the price (step 2). Please tell the admin.', 'No new receipt is made for a changed record. If you have an older receipt, keep it safe.'],
    ['incomplete', { state: 'incomplete', problems: [{ code: 'step_not_recorded', key: 'agreement:2' }] }, 'One step has no seal: a price was agreed. If you did not do this, tell the admin.', null],
    ['waiting', { state: 'waiting', waiting: ['closed'] }, 'The seal is being added. Look again in a minute.', null],
  ];
  test.each(states)('the check says "%s" in one plain line', async (state, check, line, receiptLine) => {
    const calls = mockApi(asWorker(recordRoute({ check: CHECK(check), ...(receiptLine ? { receipt: null } : {}) })));
    renderAt('/worker/jobs/b1/record');
    const box = await screen.findByTestId('record-check');
    expect(box).toHaveAttribute('data-state', state);
    expect(box).toHaveTextContent(line);
    if (receiptLine) expect(screen.getByRole('region', { name: 'Your receipt' })).toHaveTextContent(receiptLine);
    else expect(screen.getByRole('link', { name: 'Send on WhatsApp' })).toBeInTheDocument();
    await userEvent.setup().click(within(box).getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(calls.filter((c) => c.key === 'GET /bookings/b1/record')).toHaveLength(2));
  });

  test('the words about the work are sealed, so both people see them: before they agree and in the record', async () => {
    const words = 'The socket in the hall is loose.';
    const parts = { ...PARTS, work: { ...PARTS.work, description: words } };
    mockApi(asCustomer(recordRoute({ entries: [{ ...ENTRIES[1], content: { ...ENTRIES[1].content, ...parts } }] })));
    const page = renderAt('/bookings/b1/record');
    expect(await screen.findByRole('region', { name: 'What you both agreed' })).toHaveTextContent(words);
    page.unmount();
    const waiting = { status: 'proposed', version: 1, proposedBy: 'customer', current: PRICE(), agreed: null };
    mockApi(asWorker({ 'GET /bookings/b1': { status: 200, data: { booking: booking({ description: words, terms: waiting, termsActions: ['agree_terms', 'propose_terms'], agreement: null }) } } }));
    renderAt('/worker/jobs/b1');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Agree' }));
    expect(within(await screen.findByRole('dialog')).getByTestId('agreement-lines')).toHaveTextContent(words);
  });
  test('"No price was agreed" only when that is true, not when the agreement is older than the records or has no entry', async () => {
    const words = 'No price was agreed in the app for this work.';
    const step = [{ ...ENTRIES[0], n: 1, key: 'work_done:worker', kind: 'work_done', content: { step: { by: 'worker', at: '2026-12-22T09:00:00.000Z' } } }];
    for (const [check, shown] of [[CHECK(), true], [CHECK({ before: ['offer:1', 'agreement:1'] }), false], [CHECK({ state: 'incomplete', problems: [{ code: 'step_not_recorded', key: 'agreement:1' }] }), false], [CHECK({ state: 'waiting', waiting: ['agreement:1'] }), false]]) {
      mockApi(asCustomer(recordRoute({ entries: step, photos: [], payments: [], receipt: null, check })));
      const page = renderAt('/bookings/b1/record');
      await screen.findByTestId('record-check');
      expect(Boolean(screen.queryByText(words)), JSON.stringify(check)).toBe(shown);
      page.unmount();
    }
  });
  test('an unsealed step says so; a booking from before the seals; an empty record; another person\'s booking', async () => {
    mockApi(asCustomer(recordRoute({ entries: [ENTRIES[0], { ...ENTRIES[1], sealed: false }], check: CHECK({ state: 'incomplete', problems: [{ code: 'not_sealed', n: 2, key: 'agreement:1' }], before: ['offer:1'] }) })));
    const { unmount } = renderAt('/bookings/b1/record');
    const steps = within(await screen.findByRole('region', { name: 'Every step' })).getAllByRole('listitem');
    expect(steps[0]).not.toHaveTextContent('No seal');
    expect(steps[1]).toHaveTextContent('No seal');
    expect(screen.getByText('This was agreed before records had seals.')).toBeInTheDocument();
    unmount();

    mockApi(asCustomer(recordRoute({ entries: [], photos: [], payments: [], receipt: null, check: CHECK({ state: 'none', before: ['offer:1', 'agreement:1'] }) })));
    const old = renderAt('/bookings/b1/record');
    expect(await screen.findByTestId('record-check')).toHaveTextContent('This was agreed before records had seals.');
    expect(screen.queryByRole('region', { name: 'Every step' })).toBeNull();
    old.unmount();

    mockApi(asCustomer(recordRoute({ entries: [], photos: [], payments: [], receipt: null, check: CHECK({ state: 'none' }) })));
    const empty = renderAt('/bookings/b1/record');
    expect(await screen.findByTestId('record-check')).toHaveTextContent('There is nothing in this record yet.');
    expect(screen.queryByRole('link', { name: 'Send on WhatsApp' })).toBeNull();
    empty.unmount();

    mockApi(asCustomer({ 'GET /bookings/b1/record': { status: 404, data: { code: 'BOOKING_NOT_FOUND', message: 'x' } } }));
    renderAt('/bookings/b1/record');
    expect(await screen.findByRole('heading', { level: 1, name: 'Booking not found' })).toBeInTheDocument();
  });

  test('damaged content in the database never breaks the page', async () => {
    mockApi(asCustomer(recordRoute({ entries: [entry(1, 'agreement:1', 'agreement', {}), entry(2, 'x', null, { price: { amount: null } }, { eventAt: null, sealedAt: null, code: null, sealed: false })], check: CHECK({ state: 'changed', problems: [{ code: 'entry_changed', n: 1, key: 'agreement:1' }] }), receipt: null })));
    renderAt('/bookings/b1/record');
    expect(await screen.findByTestId('record-check')).toHaveTextContent('the record itself (step 1)');
    expect(within(screen.getByRole('region', { name: 'Every step' })).getAllByRole('listitem')).toHaveLength(2);
  });
});

describe('Check a receipt (/check), without login', () => {
  const guest = (answer) => ({ 'GET /auth/me': { status: 401, data: {} }, 'POST /records/check': { status: 200, data: answer } });
  const MATCH = { result: 'match', kind: 'agreement', eventAt: '2026-12-21T10:00:00.000Z', newer: 2, incomplete: false };

  test('a link is checked at once; only the receipt is sent, never the rest of the link', async () => {
    const calls = mockApi(guest(MATCH));
    renderAt(`/check#r=${RECEIPT}`);
    const answer = await screen.findByTestId('check-answer');
    expect(answer).toHaveAttribute('data-result', 'match');
    expect(answer).toHaveTextContent('This receipt matches our record. Nothing was changed.');
    expect(answer).toHaveTextContent('This receipt is from this step: a price was agreed (21 December 2026).');
    expect(answer).toHaveTextContent('Later, 2 more steps were added to this record.');
    expect(calls.filter((c) => c.key === 'POST /records/check').map((c) => c.body)).toEqual([{ receipt: RECEIPT }]);
    expect(screen.getByRole('heading', { level: 1, name: 'Check a receipt' })).toBeInTheDocument();
  });

  test.each([
    ['problem', { result: 'problem' }, 'This receipt is from this website, but our record is not the same any more. Keep the receipt and tell the admin.'],
    ['not_ours', { result: 'not_ours' }, 'This receipt was not made by this website, or the link is not complete.'],
    ['match', { ...MATCH, newer: 1, incomplete: true }, 'But one step in this record has no seal. The two people can see which one.'],
  ])('a pasted link: "%s"', async (result, data, line) => {
    const calls = mockApi(guest(data));
    renderAt('/check');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('textbox', { name: /^Link of the receipt/ }));
    await user.paste(`Receipt for work record BK-2026-000001. Open this link to check it: https://example.test/check#r=${RECEIPT}`);
    await user.click(within(screen.getByRole('form', { name: 'Link of the receipt' })).getByRole('button', { name: 'Check' }));
    const answer = await screen.findByTestId('check-answer');
    expect(answer).toHaveAttribute('data-result', result);
    expect(answer).toHaveTextContent(line);
    if (data.newer) expect(answer).toHaveTextContent('Later, 1 more step was added to this record.');
    expect(calls.find((c) => c.key === 'POST /records/check').body).toEqual({ receipt: RECEIPT });
  });

  test('from paper: three small fields; a wrong code gives "these codes do not match", never "not real"', async () => {
    const calls = mockApi(guest({ result: 'cannot_say' }));
    renderAt('/check');
    const form = await screen.findByRole('form', { name: 'From paper' });
    const user = userEvent.setup();
    await user.click(within(form).getByRole('button', { name: 'Check' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('Paste the link of the receipt, or type the three codes from the paper.');
    await user.type(within(form).getByRole('textbox', { name: /^Booking number/ }), 'bk-2026-000001');
    await user.type(within(form).getByRole('textbox', { name: /^Step number/ }), '4');
    await user.type(within(form).getByRole('textbox', { name: /^Code/ }), '4444 4444 4444 4444 4445');
    await user.click(within(form).getByRole('button', { name: 'Check' }));
    const answer = await screen.findByTestId('check-answer');
    expect(answer).toHaveAttribute('data-result', 'cannot_say');
    expect(answer).toHaveTextContent('These codes do not match. Maybe one was typed wrong. Use the link of the receipt if you have it.');
    expect(calls.find((c) => c.key === 'POST /records/check').body).toEqual({ booking: 'BK-2026-000001', n: 4, code: '4444 4444 4444 4444 4445' });
  });

  test('a problem of the network or too many checks is an error, never an answer about the receipt', async () => {
    mockApi({ 'GET /auth/me': { status: 401, data: {} }, 'POST /records/check': { status: 429, data: { code: 'RATE_LIMIT_CHECK', message: 'x' } } });
    renderAt(`/check#r=${RECEIPT}`);
    expect(await screen.findByText('Too many receipt checks from this network. Please wait 15 minutes and try again.')).toBeInTheDocument();
    expect(screen.queryByTestId('check-answer')).toBeNull();
  });

  test('the footer and the help centre lead to it', async () => {
    mockApi({ 'GET /auth/me': { status: 401, data: {} } });
    renderAt('/help');
    await screen.findByRole('heading', { level: 1 });
    expect(within(screen.getByRole('contentinfo')).getByRole('link', { name: 'Check a receipt' })).toHaveAttribute('href', '/check');
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Check a receipt' })).toHaveAttribute('href', '/check');
    for (const title of ['What is the work record?', 'Photos before and after', 'Keep your receipt']) expect(screen.getByRole('heading', { level: 3, name: title })).toBeInTheDocument();
  });
});

describe('notifications, page help and the three languages', () => {
  const show = (n, language = 'en') => render(<MemoryRouter><LanguageProvider initialLanguage={language}><ToastProvider><NotificationItem n={{ _id: 'n1', read: false, createdAt: '2026-12-22T10:00:00Z', ...n }} /></ToastProvider></LanguageProvider></MemoryRouter>);
  const params = { bookingId: 'b1', bookingCode: 'BK-2026-000001', skillId: 'elec_wiring', skillName: 'House wiring' };
  test('a new photo and a removed photo: words, tone and where they lead', async () => {
    mockApi({});
    show({ type: 'work_photo_added', params });
    expect(await screen.findByText('New photo of the work: House wiring')).toBeInTheDocument();
    expect(screen.getByText('Booking BK-2026-000001: the other person added a photo.')).toBeInTheDocument();
    show({ type: 'work_photo_removed', params: { ...params, reasonCode: 'person_visible', note: 'A child can be seen.' } });
    expect(await screen.findByText('Booking BK-2026-000001: an admin removed it after a report. Reason: A person can be seen.')).toBeInTheDocument();
    expect(notificationTextKey('work_photo_added')).toBe('record.notify.work_photo_added');
    expect([notificationTone('work_photo_added'), notificationTone('work_photo_removed')]).toEqual(['info', 'danger']);
    expect([notificationLink({ type: 'work_photo_added', params }, 'worker'), notificationLink({ type: 'work_photo_removed', params }, 'customer')]).toEqual(['/worker/jobs/b1', '/bookings/b1']);
  });
  test('page help for the new pages', () => {
    expect(['/check', '/bookings/b1/record', '/worker/jobs/b1/record', '/bookings/b1', '/bookings/b1/payment-record'].map((p) => pageHelpName(p))).toEqual(['checkReceipt', 'workRecord', 'workRecord', 'bookingDetail', 'paymentRecord']);
  });
  test.each([['ur', ur, 'کام کا ریکارڈ'], ['ur-Latn', urLatn, 'Kaam ka record']])('%s: the record page and the receipt check show no missing text', async (language, dict, title) => {
    mockApi(asWorker(recordRoute()));
    const page = renderAt('/worker/jobs/b1/record', { language });
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByTestId('record-check')).toHaveTextContent(lookup(dict, 'record.seal.ok'));
    expect(document.body.textContent).not.toMatch(/\b(?:record|wage|booking)\.[a-z]+[.\w]*|\{\w+\}/);
    page.unmount();
    mockApi({ 'GET /auth/me': { status: 401, data: {} }, 'POST /records/check': { status: 200, data: { result: 'match', kind: 'closed', eventAt: '2026-12-21T10:00:00.000Z', newer: 0, incomplete: false } } });
    renderAt(`/check#r=${RECEIPT}`, { language });
    expect(await screen.findByTestId('check-answer')).toHaveTextContent(lookup(dict, 'record.check.match'));
    expect(document.body.textContent).not.toMatch(/\brecord\.[a-z]+[.\w]*|\{\w+\}/);
  });
  test('honest words: a record is a record; nothing is promised that the website cannot do', () => {
    for (const dict of [en, ur, urLatn]) {
      const text = JSON.stringify([dict.record, dict.help.field.record, dict.help.screen.workRecord, dict.help.screen.checkReceipt]);
      expect(text).not.toMatch(/contract|legal document|tamper|blockchain|guarantee|\bsmart\b|\bproof\b|court|%|معاہدہ|ضمانت|muahida|zamanat/i);
    }
  });
});
