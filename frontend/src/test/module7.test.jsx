// Module 7: "Best match" on "Workers for this job": the default order, the place, the reasons in three languages,
// "Good to know", the group heading, the new-worker place, "See all points", "Only workers in ...", "Hear why", the four old
// orders with their own line, the admin's numbers and the texts. SYNTHETIC test data only; the API is a table (mockApi).
import { describe, test, expect, beforeAll, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import en from '../i18n/dictionaries/en';
import ur from '../i18n/dictionaries/ur';
import urLatn from '../i18n/dictionaries/ur-Latn';
import { createTranslator, lookup } from '../i18n/translate';
import { pointText } from '../features/jobs/matchText';
import { mockApi, me } from './mockApi';
import { renderAt, currentSearch } from './renderApp';
import { TAXONOMY_FULL } from './module6Fixtures';
import { installSpeech, uninstallSpeech, VOICES } from './speechMocks';

const LEAK = { skillId: 'plumb_leak', name: 'Water leak repair' };
const FIXTURES = { skillId: 'plumb_fixtures', name: 'Bathroom and sanitary fittings' };
const KEYS = ['skill', 'evidence', 'history', 'experience', 'reputation', 'reliability', 'location', 'availability', 'identity'];
const point = (code, params = {}) => ({ code, params });
const FACTS = [point('skill_all', { skills: [LEAK, FIXTURES] }), point('evidence', { skills: [LEAK] }), point('history_skill', { count: 6 }), point('experience', { years: 1 }), point('reputation'), point('reliability', { done: 9, accepted: 10 }), point('same_city', { city: 'Rawalpindi' }), point('available'), point('identity')];
const EFFECTS = ['raises_a_lot', 'raises', 'raises', 'little', 'raises', 'little', 'little', 'lowers', 'little'];
const matchOf = (extra = {}) => ({ place: 1, group: 1, reasons: FACTS.slice(0, 5), goodToKnow: [], factors: KEYS.map((key, i) => ({ key, effect: EFFECTS[i], fact: FACTS[i] })), newWorkerPlace: false, ...extra });
const worker = (n, match, extra = {}) => ({
  _id: `w${n}`, workerIdCode: `DLM-2026-00001${n}`, user: { name: `Worker ${n} (synthetic)` }, occupation: 'Plumber', category: 'plumbing_sanitary', city: 'Rawalpindi', availability: 'Available', verificationStatus: 'Verified',
  experienceYears: 4, skills: [{ ...LEAK, category: 'plumbing_sanitary' }], matchedSkills: [LEAK], sameCity: true, phone: '03001234567', match: matchOf({ place: n, ...match }), ...extra,
});
const JOB = {
  _id: 'j1', code: 'JR-2026-000001', state: 'open', version: 1, actions: ['edit', 'find_workers', 'request', 'close'], category: 'plumbing_sanitary', skills: [LEAK, FIXTURES], taskType: 'repair', description: '[synthetic] nalka',
  inputMode: 'text', city: 'Rawalpindi', region: 'PB', area: 'Saddar', preferredDate: null, timeSlot: null, urgent: false, budget: { amount: 98765, unit: 'job' }, bookingsCount: 0, bookings: [], analysis: null,
};
const NEARBY = worker(2, { reasons: [point('skill_some', { skills: [LEAK] }), point('nearby_city', { city: 'Islamabad' })], goodToKnow: [point('day_maybe_busy'), point('missing_skills', { skills: [FIXTURES] })] }, { city: 'Islamabad', sameCity: false });
const TRADE = worker(3, { group: 2, reasons: [point('trade_only'), point('same_city', { city: 'Rawalpindi' }), point('history_any', { count: 1 })] }, { matchedSkills: [] });
const MATCHING = { method: 'match-logistic-1', methodName: 'x', newWorkerPlace: false, nearbyCities: ['Islamabad', 'Taxila', 'Wah Cantt'] };
const FILTER = { category: 'plumbing_sanitary', city: 'Rawalpindi', marketCity: 'Rawalpindi', cityKnown: true };
const answer = (extra = {}) => ({ status: 200, data: { workers: [worker(1), NEARBY, TRADE], page: 1, limit: 20, total: 3, sort: 'match', truncated: false, filter: FILTER, matching: MATCHING, ...extra } });
const strip = ({ match: _match, ...w }) => w;
const open = (list = answer(), opts) => {
  const calls = mockApi({
    'GET /auth/me': me('customer', { _id: 'c1', name: 'Sara Khan (synthetic)' }), 'GET /meta/taxonomy': { status: 200, data: TAXONOMY_FULL }, 'GET /notifications/unread-count': { status: 200, data: { unread: 0 } },
    'GET /job-requests/j1': { status: 200, data: { job: JOB } },
    'GET /job-requests/j1/workers': (config) => (config.params.sort === 'match' ? list : { status: 200, data: { workers: [strip(worker(1))], page: 1, limit: 20, total: 1, sort: config.params.sort, truncated: false, filter: FILTER } }),
  });
  renderAt(opts?.path ?? '/job-requests/j1/workers', { language: opts?.language ?? 'en' });
  return calls;
};
const asked = (calls) => calls.filter((c) => c.key === 'GET /job-requests/j1/workers').map((c) => c.params);
const items = (list) => within(list).getAllByRole('listitem').map((li) => li.textContent.trim());

beforeAll(() => import('../pages/jobs/JobWorkers'), 60_000);
afterEach(() => uninstallSpeech());

describe('Best match is the first order and the default', () => {
  test('the page asks for sort=match, says what the order is and what is never used; no "does not rank" line', async () => {
    const calls = open();
    const cards = await screen.findAllByTestId('worker-card');
    expect(cards).toHaveLength(3);
    expect(asked(calls)[0]).toEqual({ sort: 'match', page: '1', limit: '20' });
    expect(screen.getByTestId('match-lead')).toHaveTextContent('The workers who fit this job best come first. Under each worker you see why. You decide.');
    expect(screen.getByTestId('match-lead')).toHaveTextContent('The price and the name are never used for this order.');
    expect(screen.queryByTestId('not-ranked')).toBeNull();
    const options = [...screen.getByRole('combobox', { name: /Sort by/ }).querySelectorAll('option')];
    expect([options.length, options[0].textContent, options[0].selected]).toEqual([5, 'Best match', true]);
  });

  test('a card: the place, the reasons as sentences, "Good to know", and "Send this job"', async () => {
    open();
    const [first, second] = await screen.findAllByTestId('worker-card');
    expect(first).toHaveTextContent('Place 1 in this list');
    expect(items(within(first).getByRole('list', { name: 'Why this worker: Worker 1 (synthetic)' }))).toEqual([
      'Does this work: Water leak repair, Bathroom and sanitary fittings', 'Proof checked: Water leak repair', 'Finished 6 jobs of this kind through this platform', '1 year of experience, as the worker says', 'Good reviews from customers',
    ]);
    expect(first).not.toHaveTextContent('Good to know');
    expect(items(within(second).getByRole('list', { name: 'Why this worker: Worker 2 (synthetic)' }))).toEqual(['Does a part of this work: Water leak repair', 'Nearby city: Islamabad']);
    expect(items(within(second).getByRole('list', { name: 'Good to know: Worker 2 (synthetic)' }))).toEqual(['May be busy on that day. Ask first.', 'Does not list: Bathroom and sanitary fittings']);
    expect(within(first).getByRole('link', { name: /Send this job/ })).toHaveAttribute('href', '/workers/DLM-2026-000011/request?job=j1');
  });

  test('the other workers of the trade come under their own heading; nobody with the skill: one line says so', async () => {
    open();
    const heading = await screen.findByRole('heading', { name: 'Other workers of this trade (they do not list the skill you need)' });
    const cards = screen.getAllByTestId('worker-card');
    expect(cards[1].compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(heading.compareDocumentPosition(cards[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(cards[2]).toHaveTextContent('Finished 1 job through this platform');
    expect(screen.queryByTestId('nobody-with-skill')).toBeNull();
  });

  test('group 1 empty: the line above the heading', async () => {
    open(answer({ workers: [worker(1, { group: 2, reasons: [point('trade_only')] })], total: 1 }));
    expect(await screen.findByTestId('nobody-with-skill')).toHaveTextContent('Nobody in this list has the skill you need on their profile.');
  });

  test('page 2 that starts with the other group does not say that nobody has the skill', async () => {
    open(answer({ workers: [worker(1, { place: 21, group: 2 })], total: 21, page: 2 }), { path: '/job-requests/j1/workers?page=2' });
    expect(await screen.findByRole('heading', { name: /Other workers of this trade/ })).toBeInTheDocument();
    expect(screen.queryByTestId('nobody-with-skill')).toBeNull();
  });

  test('the new-worker place: the badge and its sentence, on that card only', async () => {
    open(answer({ workers: [worker(1), worker(5, { newWorkerPlace: true })], matching: { ...MATCHING, newWorkerPlace: true } }));
    const [a, b] = await screen.findAllByTestId('worker-card');
    expect(b).toHaveTextContent('New here');
    expect(b).toHaveTextContent('New workers also get a place in the first five, so that they can start.');
    expect(a).not.toHaveTextContent('New here');
  });

  test('"See all points": nine plain names, the fact and the effect word; no number for an effect, no private field, no budget', async () => {
    open();
    const [card] = await screen.findAllByTestId('worker-card');
    const details = within(card).getByText('See all points').closest('details');
    expect(details).not.toHaveAttribute('open');
    const rows = [...details.querySelectorAll('tbody tr')];
    expect(rows.map((r) => r.dataset.factor)).toEqual(KEYS);
    expect(rows[0]).toHaveTextContent('Skills you need');
    expect(rows[2]).toHaveTextContent('Finished 6 jobs of this kind through this platform');
    expect(rows[5]).toHaveTextContent('Finished 9 of 10 jobs (a job the customer cancelled is not counted)');
    expect(rows.map((r) => r.querySelector('td').textContent.trim())).toEqual(['Raises a lot', 'Raises', 'Raises', 'Little difference', 'Raises', 'Little difference', 'Little difference', 'Lowers', 'Little difference']);
    const text = document.body.textContent;
    expect(text).not.toMatch(/%|score|weight|confiden|\bsmart\b|\bAI\b|match-logistic/i);
    expect(text).not.toMatch(/03001234567|98,?765/);
  });

  test('"Only workers in Rawalpindi" asks for nearby=no; other orders never send it and show their old line and reasons', async () => {
    const calls = open();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('switch', { name: 'Only workers in Rawalpindi' }));
    await waitFor(() => expect(asked(calls).at(-1)).toMatchObject({ sort: 'match', nearby: 'no' }));
    for (const sort of ['updated', 'experience', 'evidence', 'track_record']) {
      await user.selectOptions(screen.getByRole('combobox', { name: /Sort by/ }), sort);
      await waitFor(() => expect(asked(calls).at(-1)).toEqual({ sort, page: '1', limit: '20' }));
      expect(await screen.findByTestId('not-ranked')).toHaveTextContent('The app does not rank them.');
      expect(currentSearch()).toContain(`sort=${sort}`);
    }
    await waitFor(() => expect(screen.getAllByTestId('worker-card')).toHaveLength(1));
    expect(screen.getByTestId('worker-card')).toHaveTextContent('Offers: Water leak repair');
    expect(screen.getByTestId('worker-card')).not.toHaveTextContent('Place');
    expect(screen.queryByTestId('match-lead')).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Only workers in Rawalpindi' })).toBeNull();
  });

  test('a city without nearby cities has no such switch; an empty list names the nearby cities too', async () => {
    open(answer({ workers: [], total: 0 }));
    expect(await screen.findByText('No workers of this trade in Rawalpindi or a nearby city yet.')).toBeInTheDocument();
  });
  test('no nearby cities: no switch, the old empty text', async () => {
    open(answer({ workers: [], total: 0, matching: { ...MATCHING, nearbyCities: [] } }));
    expect(await screen.findByText('No workers of this trade in Rawalpindi yet.')).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /Only workers in/ })).toBeNull();
  });
});

describe('three languages', () => {
  test('Urdu: right to left, the Urdu reasons and skill names', async () => {
    open(answer(), { language: 'ur' });
    const [card] = await screen.findAllByTestId('worker-card');
    await waitFor(() => expect(document.documentElement.dir).toBe('rtl'));
    expect(card).toHaveTextContent('فہرست میں نمبر 1');
    expect(card).toHaveTextContent('یہ کاریگر کیوں');
    expect(card).toHaveTextContent('گاہکوں کے اچھے ریویو');
  });
  test('Roman Urdu', async () => {
    open(answer(), { language: 'ur-Latn' });
    const cards = await screen.findAllByTestId('worker-card');
    expect(cards[0]).toHaveTextContent('Fehrist mein number 1');
    expect(cards[1]).toHaveTextContent('Qareebi shehar: Islamabad');
  });

  test('every code the server can send has a text in all three languages (read from the backend files)', () => {
    const read = (f) => readFileSync(resolve(process.cwd(), '..', 'backend', f), 'utf8');
    const reasons = read('services/matching/reasons.js');
    const codes = new Set([...reasons.matchAll(/point\(([^)]*)/g)].flatMap((m) => [...m[1].split(', {')[0].matchAll(/'([a-z_]+)'/g)].map((x) => x[1])).filter((c) => !['Busy', 'same'].includes(c)));
    expect(codes.size).toBeGreaterThanOrEqual(25);
    const effects = [...read('config/matching.js').matchAll(/'(raises_a_lot|raises|little|lowers)'/g)].map((m) => m[1]).concat([...read('services/matching/score.js').matchAll(/'(raises_a_lot|raises|little|lowers)'/g)].map((m) => m[1]));
    expect(new Set(effects)).toEqual(new Set(['raises_a_lot', 'raises', 'little', 'lowers']));
    for (const [lang, dict] of Object.entries({ en, ur, 'ur-Latn': urLatn })) {
      for (const code of codes) expect(lookup(dict, code === 'same_city' ? 'jobs.workers.sameCity' : `jobs.match.${code}`), `${lang} ${code}`).toBeTruthy();
      for (const key of KEYS) expect(lookup(dict, `jobs.match.factor.${key}`), `${lang} ${key}`).toBeTruthy();
      for (const e of new Set(effects)) expect(lookup(dict, `jobs.match.effect.${e}`), `${lang} ${e}`).toBeTruthy();
    }
  });

  // Every sentence must be true for the numbers behind it
  describe('true sentences', () => {
    const say = Object.fromEntries([['en', en], ['ur', ur], ['ur-Latn', urLatn]].map(([lang, dict]) => [lang, (p) => pointText(createTranslator(lang, dict, en), p, (s) => s.name)]));
    test('finished jobs: a job that the customer cancelled is not counted, and the sentence says so; the same grammar for 1 and 2', () => {
      const p = (done, accepted) => point('reliability', { done, accepted });
      expect(say.en(p(4, 4))).toBe('Finished 4 of 4 jobs (a job the customer cancelled is not counted)');
      expect(say.ur(p(1, 2))).toBe('2 میں سے 1 کام مکمل (جو کام گاہک نے منسوخ کیا وہ شمار نہیں)');
      expect(say['ur-Latn'](p(1, 2))).toBe('2 mein se 1 kaam mukammal (jo kaam gahak ne mansookh kiya woh shumar nahi)');
      expect(say.ur(p(2, 2))).toBe(say.ur(p(1, 2)).replace('1', '2'));
    });
    test('nothing to count yet: never "no accepted job", because a customer may have cancelled one', () => {
      expect(say.en(point('reliability_none'))).toBe('No finished or missed job here yet');
      expect(say.ur(point('reliability_none'))).not.toContain('قبول');
      expect(say['ur-Latn'](point('reliability_none'))).not.toMatch(/qabool/i);
    });
    test('proof in question names the skill', () => {
      for (const lang of ['en', 'ur', 'ur-Latn']) expect(say[lang](point('disputed_proof', { skills: [LEAK] }))).toContain('Water leak repair');
      expect(say.en(point('disputed_proof', { skills: [LEAK] }))).toBe('Proof in question: Water leak repair');
    });
  });


  test('honest words: no text of this module says smart, best worker, guarantee or a percentage', () => {
    for (const dict of [en, ur, urLatn]) {
      const text = JSON.stringify([{ ...dict.jobs.match, admin: undefined }, dict.jobs.guides.workerOrder, dict.jobs.guides.appearHigher]);
      expect(text).not.toMatch(/\bsmart\b|best worker|guarantee|%|score|confiden/i);
    }
  });
});

describe('"Hear why"', () => {
  test('says the name, the reasons and the good-to-know points; a second press stops it', async () => {
    const synth = installSpeech({ voices: [VOICES.en] });
    open();
    const user = userEvent.setup();
    const cards = await screen.findAllByTestId('worker-card');
    const button = within(cards[1]).getByRole('button', { name: 'Hear why: Worker 2 (synthetic)' });
    await user.click(button);
    await waitFor(() => expect(synth.last?.text).toBe('Worker 2 (synthetic). Does a part of this work: Water leak repair. Nearby city: Islamabad. Good to know: May be busy on that day. Ask first. Does not list: Bathroom and sanitary fittings.'));
    expect(button).toHaveAttribute('aria-pressed', 'true');
    await user.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'false');
  });
  test('Roman Urdu is spoken in Urdu, with Urdu skill names', async () => {
    const synth = installSpeech({ voices: [VOICES.ur] });
    open(answer(), { language: 'ur-Latn' });
    const user = userEvent.setup();
    await user.click(within((await screen.findAllByTestId('worker-card'))[0]).getByRole('button', { name: /^Wajah sunein/ }));
    await waitFor(() => expect(synth.last?.text).toMatch(/یہ کام کرتے ہیں/));
    expect(synth.last.text).not.toMatch(/Yeh kaam|Water leak/);
    expect(synth.last.lang).toMatch(/^ur/);
  });
  test('no voice on this device: a plain sentence', async () => {
    installSpeech({ voices: [] });
    open(answer(), { language: 'ur' });
    const user = userEvent.setup();
    const [card] = await screen.findAllByTestId('worker-card');
    await user.click(within(card).getByRole('button', { name: /^وجہ سنیں/ }));
    expect(await within(card).findByText('اس آلے میں اس زبان کی آواز نہیں ہے۔ وجہ اوپر لکھی ہے۔')).toBeInTheDocument();
  });
});

describe('admin: the numbers behind an order', () => {
  const num = (v) => Object.fromEntries(KEYS.map((k, i) => [k, v + i / 100]));
  const NUMBERS = (extra = {}) => ({
    job: { _id: 'j1', code: 'JR-2026-000001' }, method: 'match-logistic-1', methodName: 'Weighted sum, weights learned from simulated jobs', kind: 'trained', modelId: '3bfddb8ce2c1', live: true, weights: num(1), means: num(0.4), considered: 2, truncated: false,
    workers: [{ place: 1, group: 1, name: 'Worker 1 (synthetic)', workerIdCode: 'DLM-2026-000011', values: num(0.5), contributions: num(-0.03), score: 3.1234, newWorkerPlace: false }, { place: 2, group: 2, name: 'Worker 2 (synthetic)', workerIdCode: 'DLM-2026-000012', values: num(0.2), contributions: num(0.1), score: 1.5, newWorkerPlace: true }], ...extra,
  });
  const LISTED = { ...JOB, budget: undefined, customer: { name: 'Sara Khan (synthetic)' }, createdAt: '2026-12-26T05:00:00.000Z', analysisMethod: 'rules' };
  const openDrawer = async (routes = {}) => {
    const calls = mockApi({
      'GET /auth/me': me('admin', { _id: 'a1', name: 'Test Admin' }), 'GET /meta/taxonomy': { status: 200, data: TAXONOMY_FULL }, 'GET /admin/job-requests': { status: 200, data: { jobs: [LISTED], page: 1, limit: 20, total: 1 } },
      'GET /admin/job-requests/j1': { status: 200, data: { job: { ...LISTED, budget: null } } },
      'GET /admin/job-requests/j1/matching': (config) => ({ status: 200, data: config.params.method === 'formula' ? NUMBERS({ method: 'match-formula-1', methodName: 'Weighted sum, weights set by hand', kind: 'formula', modelId: null, live: false }) : NUMBERS() }), ...routes,
    });
    const user = userEvent.setup();
    renderAt('/admin/job-requests');
    await user.click(await screen.findByRole('button', { name: 'Open JR-2026-000001' }));
    const section = await screen.findByTestId('matching-numbers');
    return { calls, user, section };
  };

  test('the method, the model, the weights, the table with values, contributions and score, and the fixed note', async () => {
    const { section } = await openDrawer();
    expect(within(section).getByRole('heading', { name: 'How workers are ordered' })).toBeInTheDocument();
    expect(section).toHaveTextContent('The numbers are for checking. Customers see only the reasons.');
    const table = await within(section).findByRole('table');
    expect(section).toHaveTextContent('match-logistic-1');
    expect(section).toHaveTextContent('3bfddb8ce2c1');
    expect(section).toHaveTextContent('2 workers in the order. In each cell:'); // two sentences, not one
    expect(table.querySelector('tr[data-row="weights"]')).toHaveTextContent('1.0000');
    expect(table.querySelector('tr[data-row="means"]')).toHaveTextContent('0.4000');
    const rows = [...table.querySelectorAll('tbody tr[data-worker]')];
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Worker 1 (synthetic)');
    expect(rows[0]).toHaveTextContent('3.1234');
    expect(rows[0]).toHaveTextContent('0.5000');
    expect(rows[0]).toHaveTextContent('−0.0300');
    expect(rows[1]).toHaveTextContent('+0.1000');
    expect(rows[1]).toHaveTextContent('New-worker place');
  });

  test('the switch Live / Formula / Trained asks the server', async () => {
    const { calls, user, section } = await openDrawer();
    await within(section).findByRole('table');
    await user.click(within(section).getByRole('button', { name: 'Formula' }));
    await waitFor(() => expect(section).toHaveTextContent('match-formula-1'));
    expect(within(section).getByRole('button', { name: 'Formula' })).toHaveAttribute('aria-pressed', 'true');
    expect(calls.filter((c) => c.key.endsWith('/matching')).map((c) => c.params.method)).toEqual(['live', 'formula']);
  });

  test('nobody to order: a plain sentence', async () => {
    const { section } = await openDrawer({ 'GET /admin/job-requests/j1/matching': { status: 200, data: NUMBERS({ workers: [], considered: 0 }) } });
    expect(await within(section).findByText('No worker of this trade in this city or a nearby one.')).toBeInTheDocument();
  });
});

describe('admin: the booking', () => {
  const BOOKING = {
    _id: 'b1', code: 'BK-2026-000031', status: 'requested', skillId: 'plumb_leak', skillName: 'Water leak repair', category: 'plumbing_sanitary', preferredDate: '2026-12-27', timeSlot: 'morning', city: 'Rawalpindi', area: 'Saddar', description: '',
    worker: { name: 'Worker 1 (synthetic)', workerIdCode: 'DLM-2026-000011' }, customer: { name: 'Sara Khan (synthetic)' }, actions: [], timeline: [], dispute: null, review: null, contact: null, noShow: {}, createdAt: '2026-12-26T06:00:00Z',
  };
  const RECORD = { method: 'match-logistic-1', modelId: '3bfddb8ce2c1', place: 2, considered: 14, newWorkerPlace: false, factors: null };
  test.each([
    ['in the list', RECORD, 'Best match when the job was sent: place 2 of 14 (match-logistic-1)'],
    ['not in the list', { ...RECORD, place: null }, 'Best match when the job was sent: not in the list of 14 (match-logistic-1)'],
    ['no record (an older booking)', undefined, null],
  ])('%s', async (_name, match, line) => {
    mockApi({
      'GET /auth/me': me('admin', { _id: 'a1', name: 'Test Admin' }), 'GET /meta/taxonomy': { status: 200, data: TAXONOMY_FULL },
      'GET /admin/bookings': { status: 200, data: { bookings: [BOOKING], page: 1, limit: 25, total: 1 } }, 'GET /admin/bookings/b1': { status: 200, data: { booking: { ...BOOKING, ...(match ? { match } : {}) } } },
    });
    renderAt('/admin/bookings');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Open booking BK-2026-000031' }));
    await within(await screen.findByRole('dialog')).findByText(/Sara Khan/);
    if (line) expect(await screen.findByTestId('booking-match')).toHaveTextContent(line);
    else expect(screen.queryByTestId('booking-match')).toBeNull();
  });
});

describe('help', () => {
  test('the Help centre explains the order to customers and to workers', async () => {
    mockApi({ 'GET /auth/me': { status: 401, data: {} } });
    renderAt('/help');
    const order = (await screen.findByRole('heading', { name: 'How is the order of workers made?' })).closest('article');
    for (const words of ['Never used: the price', 'place five', 'made-up example jobs', 'You decide']) expect(order).toHaveTextContent(words);
    const higher = screen.getByRole('heading', { name: 'How do I appear higher?' }).closest('article');
    expect(higher).toHaveTextContent('Nobody can pay for a higher place.');
  });
  test('the help of the order box no longer says that the app never ranks', () => {
    expect(en.help.field.jobs.workersSort).toMatch(/Best match/);
    expect(en.help.field.jobs.workersSort).toMatch(/The other orders do not rank/);
    expect(ur.help.field.jobs.workersSort).toContain(ur.jobs.match.sort);
    expect(urLatn.help.field.jobs.workersSort).toContain(urLatn.jobs.match.sort);
  });
});
