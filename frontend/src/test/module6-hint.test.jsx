// The classifier's trade is a hint ("Maybe: …"), never a pre-selected choice. Only the screen
// changes: the API answers, the stored analysis and the statistics are as before. The analyzer answers used here are
// real answers of the live hybrid (module6Fixtures.js, generated from the backend code). SYNTHETIC texts only.
import { describe, test, expect, beforeAll } from 'vitest';
import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, me } from './mockApi';
import { renderAt } from './renderApp';
import { GATED_ANALYSES, HYBRID_ANALYSES, TAXONOMY_FULL } from './module6Fixtures';
import { EMPTY_FORM, tryRows } from '../features/jobs/jobText';
import { hintTradeOf, mergeSuggestions, suggestionsOf, suggestionWords } from '../features/jobs/mergeSuggestions';
import { savedTradeSource } from '../features/jobs/useSavedTradeSource';
import { lookup } from '../i18n/translate';
import { formatRupees } from '../utils/masks';
import en from '../i18n/dictionaries/en';
import ur from '../i18n/dictionaries/ur';
import urLatn from '../i18n/dictionaries/ur-Latn';

const { NB, GREETING, TRUCK, TWO_TRADES, PINDI_HYBRID } = HYBRID_ANALYSES;
const CATEGORY_OF = new Map(TAXONOMY_FULL.skills.map((s) => [s.id, s.category]));
const skillCategory = (id) => CATEGORY_OF.get(id) ?? null;
const merge = (form, touched, analysis) => mergeSuggestions(form, new Set(touched), analysis, { skillCategory, formatAmount: formatRupees });
// the same answer, as if the word lists had given the trade
const asRules = (a) => ({ ...a, category: { ...a.category, source: 'rules', matched: a.category.words, words: [] } });
const DICTS = { en, ur, 'ur-Latn': urLatn };
const missingIn = (key) => Object.entries(DICTS).filter(([, d]) => typeof lookup(d, key) !== 'string').map(([l]) => l);

const customerRoutes = (extra = {}) => ({
  'GET /auth/me': me('customer', { _id: 'c1', name: 'Sara Khan (synthetic)' }),
  'GET /meta/taxonomy': { status: 200, data: TAXONOMY_FULL },
  'GET /notifications/unread-count': { status: 200, data: { unread: 0 } },
  ...extra,
});

// step 1 -> step 2 with this analyzer answer
async function toDetails(user, text, analysis, language = 'en') {
  const calls = mockApi(customerRoutes({ 'POST /job-requests/analyze': { status: 200, data: analysis } }));
  renderAt('/job-requests/new', { language });
  const box = await screen.findByRole('textbox', { name: lookup(DICTS[language], 'jobs.describe.label') });
  await user.click(box);
  await user.paste(text);
  await user.click(screen.getByRole('button', { name: lookup(DICTS[language], 'jobs.new.toDetails') }));
  await screen.findByTestId('job-budget-step');
  return calls;
}
const tradeRadios = () => within(screen.getAllByRole('group').find((g) => g.querySelector('input[name=category]'))).getAllByRole('radio');
const checkedTrade = () => tradeRadios().find((r) => r.checked)?.value ?? null;
const checkedTask = () => document.querySelector('input[name=taskType]:checked')?.value ?? null;

beforeAll(async () => {
  await Promise.all([import('../pages/jobs/DescribeJob'), import('../pages/jobs/JobRequestPage'), import('../features/jobs/JobDetailsForm')]);
}, 60_000);

describe('the classifier\'s trade is not pre-selected (pure helpers)', () => {
  test('hintTradeOf: the classifier\'s trade only (source "nb"); a word-list trade or no trade gives none', () => {
    expect(hintTradeOf(NB)).toBe('painting_renovation');
    expect(hintTradeOf(TWO_TRADES)).toBe('plumbing_sanitary');
    expect(hintTradeOf(PINDI_HYBRID)).toBeNull();
    expect(hintTradeOf(null)).toBeNull();
    expect(hintTradeOf({ category: { suggested: null, source: null } })).toBeNull();
  });

  test('source "nb": no trade, no skills and no trade-default kind of work; a kind of work from the words stays', () => {
    expect(suggestionsOf(NB)).toMatchObject({ category: null, taskType: 'repair' }); // "kharab" is a repair word
    expect(suggestionsOf(TRUCK)).toMatchObject({ category: null, taskType: null }); // "moving" was only the trade's default
    expect(merge(EMPTY_FORM, [], NB).form).toMatchObject({ category: null, skills: [], taskType: 'repair' });
    expect(merge(EMPTY_FORM, [], TWO_TRADES).form).toMatchObject({ category: null, skills: [], taskType: null }); // plumb_general is not ticked
    expect(merge(EMPTY_FORM, [], TRUCK).form).toMatchObject({ category: null, skills: [], taskType: null });
  });

  test('source "rules": exactly as before (pre-selected trade, its skills, its kind of work)', () => {
    expect(suggestionsOf(PINDI_HYBRID)).toMatchObject({ category: 'plumbing_sanitary', taskType: 'repair', city: 'Rawalpindi' });
    expect(merge(EMPTY_FORM, [], PINDI_HYBRID).form).toMatchObject({ category: 'plumbing_sanitary', skills: ['plumb_leak', 'plumb_fixtures'], taskType: 'repair', city: 'Rawalpindi', timeSlot: 'morning' });
    // and the same answer marked as a word-list trade is pre-selected
    expect(merge(EMPTY_FORM, [], asRules(TRUCK)).form).toMatchObject({ category: 'moving_loading', taskType: 'moving' });
  });

  test('a classifier trade is never offered as "New suggestion … use it?" (it is a hint)', () => {
    const { offers } = merge({ ...EMPTY_FORM, category: 'electrical_solar' }, ['category'], NB);
    expect(offers).not.toHaveProperty('category');
    // a word-list trade is still offered, as before
    expect(merge({ ...EMPTY_FORM, category: 'electrical_solar' }, ['category'], PINDI_HYBRID).offers.category).toBe('plumbing_sanitary');
  });

  test('after the person chose the hint\'s trade, checking again keeps it and its usual kind of work (as the old pre-selection)', () => {
    const chosen = { ...EMPTY_FORM, category: 'moving_loading', taskType: 'moving' };
    expect(merge(chosen, ['category'], TRUCK).form).toMatchObject({ category: 'moving_loading', taskType: 'moving' });
    // a kind of work the person changed is kept
    expect(merge({ ...chosen, taskType: 'cleaning' }, ['category', 'taskType'], TRUCK).form.taskType).toBe('cleaning');
    // another trade chosen: no trade default from the classifier
    expect(merge({ ...EMPTY_FORM, category: 'domestic_work' }, ['category'], TRUCK).form.taskType).toBeNull();
  });

  test('the words next to a chosen hint trade and its usual kind of work; none for another trade', () => {
    expect(suggestionWords('category', { ...EMPTY_FORM, category: 'moving_loading' }, TRUCK)).toEqual({ fromCategory: false, words: ['truck'] });
    expect(suggestionWords('category', { ...EMPTY_FORM, category: 'domestic_work' }, TRUCK)).toBeNull();
    expect(suggestionWords('category', EMPTY_FORM, TRUCK)).toBeNull();
    expect(suggestionWords('taskType', { ...EMPTY_FORM, category: 'moving_loading', taskType: 'moving' }, TRUCK)).toEqual({ fromCategory: true, words: [] });
    expect(suggestionWords('taskType', { ...EMPTY_FORM, category: 'domestic_work', taskType: 'moving' }, TRUCK)).toBeNull();
    // the rules: unchanged
    expect(suggestionWords('category', { ...EMPTY_FORM, category: 'plumbing_sanitary' }, PINDI_HYBRID)).toEqual({ fromCategory: false, words: ['tapak', 'nalka', 'bathroom'] });
  });

  test('admin "Try the analyzer": a classifier trade reads "Maybe: …"; a word-list trade is a plain answer', () => {
    const t = (key, values = {}) => String(lookup(en, key)).replace(/\{(\w+)\}/g, (_, k) => values[k]);
    const labels = { categoryLabel: (id) => TAXONOMY_FULL.categories.find((c) => c.id === id)?.label ?? id, skillName: (s) => s.name };
    expect(tryRows(t, NB, labels)[0][1]).toBe('Maybe: Painting & Renovation');
    expect(tryRows(t, PINDI_HYBRID, labels)[0][1]).toBe('Plumbing & Sanitary');
  });
});

describe('the hint card on step 2 of "Describe a job"', () => {
  test('a classifier trade: no tile chosen, the hint card with "Maybe:", the words and "Choose this"; the word-based kind of work stays', async () => {
    const user = userEvent.setup();
    await toDetails(user, 'Kamre ki deewar kharab ho gayi hai', NB);
    expect(checkedTrade()).toBeNull();
    const hint = screen.getByTestId('trade-hint');
    expect(hint).toHaveTextContent('Maybe: Painting & Renovation');
    expect(hint).toHaveTextContent('Suggested from your words:');
    expect(within(hint).getByText('kamre')).toBeInTheDocument();
    expect(within(hint).getByRole('button', { name: 'Choose this' })).toBeInTheDocument();
    // the hint is above the trade tiles
    const tiles = tradeRadios()[0];
    expect(hint.compareDocumentPosition(tiles) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(checkedTask()).toBe('repair');
    expect(screen.queryByText('Choose the trade.')).toBeNull();
    expect(document.body.textContent).not.toMatch(/\bAI\b|confiden|%|probab|score/i);
  });

  test('"Choose this" selects the trade and applies what the old pre-selection applied (its skills; its usual kind of work); the hint hides', async () => {
    const user = userEvent.setup();
    await toDetails(user, 'Truck chahiye', TRUCK);
    expect(screen.getByTestId('trade-hint')).toHaveTextContent('Maybe: Moving & Loading');
    expect(checkedTask()).toBe('none'); // "Not sure": the trade's default is not pre-selected
    await user.click(within(screen.getByTestId('trade-hint')).getByRole('button', { name: 'Choose this' }));
    const old = merge(EMPTY_FORM, [], asRules(TRUCK)).form;
    expect(checkedTrade()).toBe(old.category);
    expect(checkedTask()).toBe(old.taskType);
    expect(screen.queryByTestId('trade-hint')).toBeNull();
    expect(screen.getByRole('radio', { name: /Moving & Loading/ }).closest('label')).toHaveTextContent('Suggested from your words:');
    expect(document.querySelector('input[name=taskType][value=moving]').closest('label')).toHaveTextContent('Suggested: usual for this trade');
  });

  test('"Choose this" with the keyboard: the focus moves to the chosen trade, not to the top of the page', async () => {
    const user = userEvent.setup();
    await toDetails(user, 'Truck chahiye', TRUCK);
    within(screen.getByTestId('trade-hint')).getByRole('button', { name: 'Choose this' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByTestId('trade-hint')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('radio', { name: /Moving & Loading/ })));
    expect(document.activeElement).toBeChecked();
    // choosing another tile by hand moves nothing (the radio there has the focus already)
    await user.click(screen.getByRole('radio', { name: /Electrical & Solar/ }));
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: /Electrical & Solar/ }));
  });

  test('"Choose this" ticks the suggested skills of the trade, as the old pre-selection did', async () => {
    const user = userEvent.setup();
    await toDetails(user, 'Mujhe kal ek electrician aur ek plumber chahiye', TWO_TRADES);
    expect(checkedTrade()).toBeNull();
    expect(screen.queryByTestId('job-skills')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Choose this' }));
    expect(checkedTrade()).toBe('plumbing_sanitary');
    expect(merge(EMPTY_FORM, [], asRules(TWO_TRADES)).form.skills).toEqual(['plumb_general']);
    expect(screen.getByRole('checkbox', { name: /General plumbing work/ })).toBeChecked();
  });

  test('choosing another tile works as before and hides the hint', async () => {
    const user = userEvent.setup();
    await toDetails(user, 'Kamre ki deewar kharab ho gayi hai', NB);
    await user.click(screen.getByRole('radio', { name: /Construction & Masonry/ }));
    expect(checkedTrade()).toBe('construction_masonry');
    expect(screen.queryByTestId('trade-hint')).toBeNull();
    expect(screen.getByRole('radio', { name: /Construction & Masonry/ }).closest('label')).not.toHaveTextContent('Suggested from your words');
  });

  test('a word-list trade: pre-selected as before, no hint card', async () => {
    const user = userEvent.setup();
    await toDetails(user, 'Bathroom ka nalka tapak raha hai, Pindi mein, kal subah', PINDI_HYBRID);
    expect(checkedTrade()).toBe('plumbing_sanitary');
    expect(screen.queryByTestId('trade-hint')).toBeNull();
    expect(screen.getByRole('checkbox', { name: /Water leak repair/ })).toBeChecked();
  });

  test('Urdu, right to left: "شاید: …" and "یہ چنیں"; Roman Urdu: "Shayad: …" and "Yeh chunein"', async () => {
    const user = userEvent.setup();
    await toDetails(user, 'Kamre ki deewar kharab ho gayi hai', NB, 'ur');
    await waitFor(() => expect(document.documentElement).toHaveAttribute('dir', 'rtl'));
    const hint = screen.getByTestId('trade-hint');
    expect(hint).toHaveTextContent('شاید: رنگ و روغن اور مرمت');
    expect(within(hint).getByRole('button', { name: 'یہ چنیں' })).toBeInTheDocument();
  });

  test('Roman Urdu: "Shayad: …" and "Yeh chunein"', async () => {
    const user = userEvent.setup();
    await toDetails(user, 'Kamre ki deewar kharab ho gayi hai', NB, 'ur-Latn');
    const hint = screen.getByTestId('trade-hint');
    expect(hint).toHaveTextContent('Shayad: Rang o Rogan aur Marammat');
    expect(within(hint).getByRole('button', { name: 'Yeh chunein' })).toBeInTheDocument();
  });

  test('🔊 Listen on the hint card and on its button, with the help text in all three languages', async () => {
    const user = userEvent.setup();
    await toDetails(user, 'Kamre ki deewar kharab ho gayi hai', NB);
    const hint = screen.getByTestId('trade-hint');
    const keys = [...hint.querySelectorAll('[data-assist]')].map((el) => el.dataset.assist);
    expect(keys).toEqual(['jobs.hint', 'jobs.hintChoose']);
    for (const key of keys) expect(missingIn(`help.field.${key}`), key).toEqual([]);
    expect(within(hint).getAllByRole('button', { name: /^Listen/ })).toHaveLength(2);
    for (const key of ['jobs.hint.maybe', 'jobs.hint.choose']) expect(missingIn(key), key).toEqual([]);
  });
});

describe('"What the app understood" shows a classifier trade as "Maybe: …"', () => {
  const VERSIONS = NB.versions;
  const ANALYSIS = (extra = {}) => ({
    method: 'hybrid', versions: VERSIONS, analyzedAt: '2026-11-24T05:00:00.000Z',
    suggested: { category: 'painting_renovation', categoryTie: [], skills: [], taskType: 'repair', city: null, preferredDate: null, timeSlot: null, urgent: false, budget: null, notes: [] },
    changed: { category: false, skills: null, taskType: false, city: null, preferredDate: null, timeSlot: null, urgent: null, budget: null },
    ...extra,
  });
  const JOB = (analysis) => ({
    _id: 'j1', code: 'JR-2026-000001', state: 'open', version: 1, actions: ['edit', 'find_workers', 'request', 'close', 'delete'], category: 'painting_renovation',
    skills: [], taskType: 'repair', description: '[synthetic] Kamre ki deewar kharab ho gayi hai', inputMode: 'text', city: 'Lahore', region: 'PB', area: 'Model Town',
    preferredDate: null, timeSlot: null, urgent: false, budget: null, openUntil: '2026-12-24T05:00:00.000Z', closedAt: null, closeReason: null,
    createdAt: '2026-11-24T05:00:00.000Z', updatedAt: '2026-11-24T05:00:00.000Z', bookingsCount: 0, analysis, bookings: [],
  });
  const tradeRow = async () => {
    const table = await screen.findByTestId('understood');
    return table.querySelector('tr[data-field="category"]');
  };
  const open = (analysis, answer) => {
    const calls = mockApi(customerRoutes({ 'GET /job-requests/j1': { status: 200, data: { job: JOB(analysis) } }, 'POST /job-requests/analyze': answer }));
    renderAt('/job-requests/j1');
    return calls;
  };

  test('the pure rule: trusted only with the same versions and the same trade', () => {
    expect(savedTradeSource(ANALYSIS(), NB)).toBe('nb');
    expect(savedTradeSource(ANALYSIS(), { ...NB, versions: { ...VERSIONS, model: 'other' } })).toBeNull();
    expect(savedTradeSource(ANALYSIS(), { ...NB, category: { ...NB.category, suggested: 'home_maintenance' } })).toBeNull();
    expect(savedTradeSource(ANALYSIS({ method: 'rules', versions: { ...VERSIONS, model: null } }), null)).toBe('rules');
    expect(savedTradeSource(null, NB)).toBeNull();
    // A classifier trade without a meaningful word was never shown to the customer
    expect(savedTradeSource(ANALYSIS({ suggested: { ...ANALYSIS().suggested, category: 'plumbing_sanitary' } }), GREETING)).toBe('nb_hidden');
  });

  test('"Hello, kya haal hai" saved with another trade: the trade the customer never saw is marked "not shown"', async () => {
    const analysis = ANALYSIS({
      suggested: { ...ANALYSIS().suggested, category: 'plumbing_sanitary', taskType: null },
      changed: { ...ANALYSIS().changed, category: true, taskType: null },
    });
    open(analysis, { status: 200, data: GREETING });
    const row = await tradeRow();
    await waitFor(() => expect(row.querySelectorAll('td')[0]).toHaveTextContent('Maybe: Plumbing & Sanitary (not shown: no clear words)'));
    expect(row.querySelectorAll('td')[1]).toHaveTextContent('Painting & Renovation');
    expect(row.querySelectorAll('td')[2]).toHaveTextContent('Changed');
  });

  test('a saved hybrid job whose trade came from the classifier: "Maybe: Painting & Renovation" in the Suggested column', async () => {
    const calls = open(ANALYSIS(), { status: 200, data: NB });
    const row = await tradeRow();
    await waitFor(() => expect(row.querySelectorAll('td')[0]).toHaveTextContent('Maybe: Painting & Renovation'));
    expect(row.querySelectorAll('td')[1]).toHaveTextContent('Painting & Renovation');
    expect(row.querySelectorAll('td')[1]).not.toHaveTextContent('Maybe');
    // the saved words are checked again (nothing saved): exactly the description
    expect(calls.filter((c) => c.key === 'POST /job-requests/analyze').map((c) => c.body)).toEqual([{ text: '[synthetic] Kamre ki deewar kharab ho gayi hai' }]);
  });

  test('other versions (or an error): the source is unknown and the trade is shown as before', async () => {
    const calls = open(ANALYSIS(), { status: 200, data: { ...NB, versions: { ...VERSIONS, model: 'b0b0b0b0b0b0' } } });
    const row = await tradeRow();
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /job-requests/analyze')).toBe(true));
    expect(row.querySelectorAll('td')[0]).toHaveTextContent('Painting & Renovation');
    expect(row.querySelectorAll('td')[0]).not.toHaveTextContent('Maybe');
  });

  // A job saved with the plain hybrid is checked again by the GATED hybrid (same
  // versions). The gate only takes away classifier trades, never a word-list one, so "no trade" now means the saved
  // trade came from the classifier: "Maybe: …" (whether the customer saw it as a hint is unknown; the saved analysis
  // keeps no words). Any other method change is unknown.
  test('an older hybrid job, checked again by the gated hybrid: the saved trade is the classifier\'s', () => {
    const { NB_GATED, GREETING_GATED } = GATED_ANALYSES;
    expect(NB_GATED.versions).toEqual(VERSIONS);
    expect(savedTradeSource(ANALYSIS(), NB_GATED)).toBe('nb');
    expect(savedTradeSource(ANALYSIS({ suggested: { ...ANALYSIS().suggested, category: 'plumbing_sanitary' } }), GREETING_GATED)).toBe('nb');
    // a word-list trade is the same with or without the gate: still "rules"
    expect(savedTradeSource(ANALYSIS({ suggested: { ...ANALYSIS().suggested, category: 'plumbing_sanitary' } }), { ...PINDI_HYBRID, method: 'hybrid_gated' })).toBe('rules');
    // other versions: unknown, as before
    expect(savedTradeSource(ANALYSIS(), { ...NB_GATED, versions: { ...VERSIONS, model: 'b0b0b0b0b0b0' } })).toBeNull();
    // a job saved by the gated hybrid itself, or any other method change: no guess
    expect(savedTradeSource(ANALYSIS({ method: 'hybrid_gated' }), NB_GATED)).toBeNull();
    expect(savedTradeSource(ANALYSIS({ method: 'nb' }), { ...NB, method: 'hybrid_gated' })).toBeNull();
  });

  test('"Kamre ki deewar…" saved by the plain hybrid, now checked by the gated one: "Maybe: Painting & Renovation"', async () => {
    open(ANALYSIS(), { status: 200, data: GATED_ANALYSES.NB_GATED });
    const row = await tradeRow();
    await waitFor(() => expect(row.querySelectorAll('td')[0]).toHaveTextContent('Maybe: Painting & Renovation'));
    expect(row.querySelectorAll('td')[1]).not.toHaveTextContent('Maybe');
  });

  test('a job checked with the word lists only: no extra request, a plain answer', async () => {
    const calls = open(ANALYSIS({ method: 'rules', versions: { ...VERSIONS, model: null } }), { status: 500, data: {} });
    const row = await tradeRow();
    expect(row.querySelectorAll('td')[0]).toHaveTextContent('Painting & Renovation');
    expect(row.querySelectorAll('td')[0]).not.toHaveTextContent('Maybe');
    expect(calls.some((c) => c.key === 'POST /job-requests/analyze')).toBe(false);
  });
});
