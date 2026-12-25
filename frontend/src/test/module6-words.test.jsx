// No everyday filler words as reasons for the classifier's trade, and no hint without a real reason.
// The analyzer answers are real answers of the live hybrid (module6Fixtures.js). SYNTHETIC texts only.
import { describe, test, expect, beforeAll } from 'vitest';
import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, me } from './mockApi';
import { renderAt } from './renderApp';
import { ANALYSES, HYBRID_ANALYSES, TAXONOMY_FULL } from './module6Fixtures';
import { FILLER_PHRASES, FILLER_WORDS, isFillerOnly, meaningfulWords } from '../features/jobs/displayWords';
import { hintWords, suggestionWords } from '../features/jobs/mergeSuggestions';
import { EMPTY_FORM, tryRows, wordsFound } from '../features/jobs/jobText';
import { lookup } from '../i18n/translate';
import en from '../i18n/dictionaries/en';
import ur from '../i18n/dictionaries/ur';
import urLatn from '../i18n/dictionaries/ur-Latn';
// the backend's word lists, read only (the same files the analyzer uses)
import { SKILLS } from '../../../backend/config/skillTaxonomy.js';
import { SKILL_PHRASES, TASK_TYPE_WORDS } from '../../../backend/config/jobPhrases.js';

const { NB, GREETING, GREETING_UR, TRUCK, TWO_TRADES, PINDI_HYBRID } = HYBRID_ANALYSES;
const DICTS = { en, ur, 'ur-Latn': urLatn };

const customerRoutes = (extra = {}) => ({
  'GET /auth/me': me('customer', { _id: 'c1', name: 'Sara Khan (synthetic)' }),
  'GET /meta/taxonomy': { status: 200, data: TAXONOMY_FULL },
  'GET /notifications/unread-count': { status: 200, data: { unread: 0 } },
  ...extra,
});
async function toDetails(user, text, analysis, language = 'en') {
  mockApi(customerRoutes({ 'POST /job-requests/analyze': { status: 200, data: analysis } }));
  renderAt('/job-requests/new', { language });
  const box = await screen.findByRole('textbox', { name: lookup(DICTS[language], 'jobs.describe.label') });
  await user.click(box);
  await user.paste(text);
  await user.click(screen.getByRole('button', { name: lookup(DICTS[language], 'jobs.describe.check') }));
  await screen.findByTestId('found-words');
  await user.click(screen.getByRole('button', { name: lookup(DICTS[language], 'jobs.new.toDetails') }));
  await screen.findByTestId('job-budget-step');
}
const checkedTrade = () => document.querySelector('input[name=category]:checked')?.value ?? null;

beforeAll(async () => {
  await Promise.all([import('../pages/jobs/DescribeJob'), import('../features/jobs/JobDetailsForm')]);
}, 60_000);

describe('meaningfulWords (pure)', () => {
  test('a word or phrase whose tokens are ALL filler is removed; a phrase with one real word is kept', () => {
    expect(meaningfulWords(['ho gayi', 'kamre', 'hai', 'ho', 'gayi'])).toEqual(['kamre']);
    expect(meaningfulWords(['aur ek', 'plumber', 'aur'])).toEqual(['plumber']);
    expect(meaningfulWords(['ka samaan', 'samaan', 'le jana'])).toEqual(['ka samaan', 'samaan', 'le jana']);
    expect(meaningfulWords(['karna hai', 'karna', 'kuch', 'mein', 'hai'])).toEqual([]);
    expect(meaningfulWords([])).toEqual([]);
    expect(meaningfulWords(undefined)).toEqual([]);
  });

  test('"Hello, kya haal hai" leaves nothing, in every spelling and script', () => {
    expect(meaningfulWords(['hello', 'kya', 'haal', 'hai', 'kya haal', 'haal hai'])).toEqual([]);
    expect(meaningfulWords(['Hello', 'KYA', 'Haal Hai'])).toEqual([]); // case does not matter
    expect(meaningfulWords(['ہیلو', 'کیا', 'حال', 'ہے', 'کیا حال ہے'])).toEqual([]);
    expect(meaningfulWords(['هے'])).toEqual([]); // the Arabic letter ه is the Urdu ہ (as in the server's normalisation)
    expect(meaningfulWords(['assalam alaikum', 'salam', 'bhai', 'shukriya', 'thanks', 'please', 'plz'])).toEqual([]);
  });

  test('the list\'s spellings: Roman Urdu variants and the Urdu-script forms', () => {
    // One list with the server, written as the model sees the words; the variant spellings "chahye",
    // "krna", "gai" never reach the website (the server sends "chahiye", "karna", "gayi")
    for (const w of ['chahiye', 'karna', 'karwana', 'karwani', 'gaya', 'gayi', 'nahi', 'kal', 'aaj', 'abhi']) expect(isFillerOnly(w), w).toBe(true);
    for (const w of ['ہے', 'ہیں', 'ہو', 'گیا', 'گئی', 'چاہیے', 'کرنا', 'کروانا', 'نہیں', 'بھائی', 'کل', 'آج', 'ابھی', 'سلام', 'شکریہ']) expect(isFillerOnly(w), w).toBe(true);
    for (const w of ['a', 'the', 'is', 'i', 'we', 'my', 'our', 'need', 'want']) expect(isFillerOnly(w), w).toBe(true);
  });

  test('more everyday words, and "theek hai" / "ٹھیک ہے" as whole phrases only', () => {
    // real answers of the live hybrid (the reviewer's run): "Hi, how are you" -> "how"; "ok theek hai" -> "theek hai";
    // "acha theek hai shukriya" -> "acha", "theek"
    for (const w of ['how', 'what', 'ok', 'okay', 'acha', 'achha', 'accha', 'ji', 'haan', 'جی', 'ہاں', 'اچھا']) expect(isFillerOnly(w), w).toBe(true);
    expect(meaningfulWords(['how'])).toEqual([]);
    expect(meaningfulWords(['theek hai', 'Theek Hai', 'ٹھیک ہے'])).toEqual([]); // the server sends "thik hai" as "theek hai"
    // "theek" alone is a repair word ("theek karna"), so it stays a reason: that text still gets a hint (documented)
    expect(meaningfulWords(['acha', 'theek'])).toEqual(['theek']);
    expect(isFillerOnly('theek')).toBe(false);
    expect(isFillerOnly('theek hai bhai')).toBe(false); // phrases count only whole
    expect(FILLER_PHRASES.size).toBe(2);
  });

  test('never a trade, appliance, part or problem word (named examples)', () => {
    for (const w of ['pankha', 'nalka', 'light', 'kharab', 'leak', 'rang', 'kamra', 'kamre', 'deewar', 'plumber', 'truck', 'samaan', 'ac', 'geyser', 'پنکھا', 'نلکا', 'خراب']) {
      expect(isFillerOnly(w), w).toBe(false);
    }
  });

  test('no term of the word lists (taxonomy terms, problem phrases, kind-of-work words) consists of filler words only', () => {
    const terms = [
      ...SKILLS.flatMap((s) => [...s.strong, ...s.weak]),
      ...Object.values(SKILL_PHRASES).flat(),
      ...TASK_TYPE_WORDS.flatMap(([, list]) => list),
    ].map((t) => t.replace(/\+/g, ' '));
    expect(terms.length).toBeGreaterThan(600);
    expect(terms.filter(isFillerOnly)).toEqual([]);
    // so "theek" (as in "theek karna", repair) and the Urdu "ٹھیک" are NOT filler words
    expect(isFillerOnly('theek karna')).toBe(false);
    expect(isFillerOnly('ٹھیک')).toBe(false);
  });

  test('the list is short, explicit and lower case (one spelling per entry)', () => {
    expect(FILLER_WORDS.size).toBeLessThan(200);
    for (const w of FILLER_WORDS) expect(w, w).toBe(w.toLowerCase().trim());
  });

  test('the word lists\' matched words are shown unchanged (the filter is only for the classifier\'s words)', () => {
    // "kal" is on the filler list but it is the real reason for "tomorrow": the rules' words are never filtered
    expect(wordsFound(PINDI_HYBRID)).toEqual(['tapak', 'nalka', 'bathroom', 'pindi', 'kal', 'subah']);
    expect(suggestionWords('day', { ...EMPTY_FORM, day: 'tomorrow' }, PINDI_HYBRID).words).toEqual(['kal']);
    expect(suggestionWords('category', { ...EMPTY_FORM, category: 'plumbing_sanitary' }, PINDI_HYBRID).words).toEqual(['tapak', 'nalka', 'bathroom']);
    // the filter WOULD remove real reasons from the word lists' answers (so it is not applied to them)
    const removed = Object.values(ANALYSES).flatMap((a) => wordsFound(a).filter(isFillerOnly));
    expect(removed).toContain('kal');
  });

  test('the classifier\'s words on the hint and the admin row: meaningful words only', () => {
    expect(hintWords(NB)).toEqual(['kamre']);
    expect(hintWords(GREETING)).toEqual([]);
    expect(hintWords(GREETING_UR)).toEqual([]);
    expect(hintWords(TRUCK)).toEqual(['truck']);
    expect(suggestionWords('category', { ...EMPTY_FORM, category: 'painting_renovation' }, NB).words).toEqual(['kamre']);
    const t = (key, values = {}) => String(lookup(en, key)).replace(/\{(\w+)\}/g, (_, k) => values[k]);
    const labels = { categoryLabel: (id) => TAXONOMY_FULL.categories.find((c) => c.id === id)?.label ?? id, skillName: (s) => s.name };
    expect(tryRows(t, NB, labels)[0][2]).toBe('kamre');
    expect(tryRows(t, TWO_TRADES, labels)[0][2]).toBe('plumber');
    // no real reason: the admin sees that the customer was shown no hint
    expect(tryRows(t, GREETING, labels)[0]).toEqual(['category', 'Maybe: Plumbing & Sanitary (not shown: no clear words)', '—']);
  });
});

describe('the screens', () => {
  test('"Kamre ki deewar kharab ho gayi hai": the hint shows only meaningful reasons (no "hai", "ho", "ho gayi")', async () => {
    const user = userEvent.setup();
    await toDetails(user, 'Kamre ki deewar kharab ho gayi hai', NB);
    const hint = screen.getByTestId('trade-hint');
    const words = [...hint.querySelectorAll('span')].map((s) => s.textContent).filter((w) => ['kamre', 'hai', 'ho', 'gayi', 'ho gayi'].includes(w));
    expect(words).toEqual(['kamre']);
    await user.click(within(hint).getByRole('button', { name: 'Choose this' }));
    const label = screen.getByRole('radio', { name: /Painting & Renovation/ }).closest('label');
    expect(label).toHaveTextContent('Suggested from your words:');
    for (const w of ['hai', 'ho', 'ho gayi', 'gayi']) expect(within(label).queryByText(w)).toBeNull();
  });

  test('"Check my words" marks no filler word for a classifier trade (it shows the word lists\' words only)', async () => {
    const user = userEvent.setup();
    mockApi(customerRoutes({ 'POST /job-requests/analyze': { status: 200, data: NB } }));
    renderAt('/job-requests/new');
    await user.click(await screen.findByRole('textbox', { name: 'Describe the job in your own words' }));
    await user.paste('Kamre ki deewar kharab ho gayi hai');
    await user.click(screen.getByRole('button', { name: 'Check my words' }));
    const found = await screen.findByTestId('found-words');
    expect([...found.querySelectorAll('span')].map((s) => s.textContent)).toEqual(['kharab']);
  });

  test('"Hello, kya haal hai": no trade, no hint card, and the line "We could not tell the kind of work from your words. Please choose."', async () => {
    const user = userEvent.setup();
    await toDetails(user, 'Hello, kya haal hai', GREETING);
    expect(checkedTrade()).toBeNull();
    expect(screen.queryByTestId('trade-hint')).toBeNull();
    expect(screen.getByText('We could not tell the kind of work from your words. Please choose.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Plumbing & Sanitary.*Maybe|Maybe:/);
    // the person chooses; the line goes
    await user.click(screen.getByRole('radio', { name: /Electrical & Solar/ }));
    expect(screen.queryByText('We could not tell the kind of work from your words. Please choose.')).toBeNull();
  });

  test('the Urdu greeting in the Urdu website: no hint, the line in Urdu, right to left', async () => {
    const user = userEvent.setup();
    await toDetails(user, 'ہیلو، کیا حال ہے', GREETING_UR, 'ur');
    await waitFor(() => expect(document.documentElement).toHaveAttribute('dir', 'rtl'));
    expect(screen.queryByTestId('trade-hint')).toBeNull();
    expect(screen.getByText(lookup(ur, 'jobs.hint.unclear'))).toBeInTheDocument();
    expect(checkedTrade()).toBeNull();
  });

  test('the line in three languages', () => {
    expect(lookup(en, 'jobs.hint.unclear')).toBe('We could not tell the kind of work from your words. Please choose.');
    for (const d of [ur, urLatn]) expect(typeof lookup(d, 'jobs.hint.unclear')).toBe('string');
  });
});
