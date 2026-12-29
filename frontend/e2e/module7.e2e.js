// Module 7 end to end: "Best match" on "Workers for this job". A customer with a saved plumbing job sees the
// expected worker first with the reasons; a nearby worker is labelled and the switch hides them; a suitable new worker stands
// at place 5, also after a reload; "See all points" opens; "Send this job" makes a booking and the worker sees nothing about
// matching; the admin sees the numbers. Then axe (WCAG 2.2 AA) and "no sideways scrolling" at 360, 768 and 1280 px, in English
// and Urdu, light and dark. Synthetic accounts, the e2e database only.
//
// Every test uses cities that no other test uses (Mardan and Nowshera, Quetta, Abbottabad and Mansehra), so that workers of
// other tests never enter its list.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import mongoose from '../../backend/node_modules/mongoose/index.js';
import { E2E_MONGO_URI } from '../playwright.config.js';
import { T, login, registerUser, setLanguage, setMode, uniqueEmail, watchConsole } from './helpers.js';
import { E2E_ADMIN } from './accounts.js';

const t = T('en');
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const pktDay = (offset = 0) => new Date(Date.now() + 5 * 3600e3 + offset * 864e5).toISOString().slice(0, 10);
const phone = () => `0300${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;

let db;
test.beforeAll(async () => {
  const { hostname, pathname } = new URL(E2E_MONGO_URI.replace(/^mongodb:/, 'http:'));
  if (!['127.0.0.1', 'localhost'].includes(hostname) || !pathname.endsWith('_e2e')) throw new Error('only the local e2e database');
  db = await mongoose.createConnection(E2E_MONGO_URI, { serverSelectionTimeoutMS: 5000 }).asPromise();
});
test.afterAll(() => db?.close());

async function person(browser, role, name, lang = 'en') {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await setLanguage(page, lang);
  return { context, page, name, ...(await registerUser(page, { role, name, email: uniqueEmail(`e2e.m7.${role}`), phone: phone(), lang })) };
}

// A listed plumber through the API (one browser context per worker, closed again unless `keep`).
async function plumber(browser, name, { city, years = 3, availability = 'Available', skills = ['plumb_leak', 'plumb_fixtures'], keep = false }) {
  const w = await person(browser, 'worker', name);
  const saved = await w.page.request.put('/api/workers/me', { data: { phone: phone(), city, occupation: 'Plumber', category: 'plumbing_sanitary', experienceYears: years, hourlyRate: 600, availability } });
  expect(saved.ok(), await saved.text()).toBe(true);
  const added = await w.page.request.post('/api/workers/me/skills', { data: { skillIds: skills, addedVia: 'manual' } });
  expect(added.ok(), await added.text()).toBe(true);
  const code = (await (await w.page.request.get('/api/workers/me')).json()).workerIdCode;
  if (!keep) await w.context.close();
  return { ...w, code };
}

// Finished work cannot be made in minutes through the website (a job lies in the future), so the test gives a worker the
// snapshot that the app computes from finished jobs and good reviews (backend/services/reputation/snapshot.js).
async function withHistory(code, jobs) {
  await db.collection('workerprofiles').updateOne({ workerIdCode: code }, { $set: {
    verificationStatus: 'Verified',
    reputation: {
      engineVersion: 'rep-2', baseRate: 0.8, computedAt: new Date(), score: { expected: 0.9, uncertainty: 0.2, cautious: 0.8 },
      reliability: { expected: 0.9, completed: jobs, workerCancelledEarly: 0, workerCancelledLate: 0, noShows: 0, acceptedTotal: jobs },
      public: { depth: 'some', ratingAverage: 4.8, reviewCount: 4, completedJobs: jobs, perSkill: [{ skillId: 'plumb_leak', completedJobs: jobs }] },
    },
  } });
}

async function apiJob(customer, city, extra = {}) {
  const res = await customer.page.request.post('/api/job-requests', { data: {
    description: 'Bathroom ka nalka tapak raha hai, kal subah [synthetic e2e]', inputMode: 'text', category: 'plumbing_sanitary', skills: ['plumb_leak', 'plumb_fixtures'], taskType: 'repair', city,
    area: 'Main Bazaar', preferredDate: pktDay(1), timeSlot: 'morning', urgent: false, budget: { amount: 2750, unit: 'job' }, ...extra,
  } });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).job;
}
const cardsOf = (p) => p.getByTestId('worker-card');
test.use({ actionTimeout: 15_000 }); // a click that something else covers fails soon, with the reason

test('Best match: the expected worker first with the reasons, a nearby worker, the switch, See all points, Send this job; the worker sees nothing of it; the admin sees the numbers', async ({ browser }) => {
  test.setTimeout(240_000);
  const stamp = Date.now();
  const best = await plumber(browser, `E2E M7 Best ${stamp} (synthetic)`, { city: 'Mardan', years: 12, keep: true });
  const near = await plumber(browser, `E2E M7 Nearby ${stamp} (synthetic)`, { city: 'Nowshera', years: 6 });
  await withHistory(best.code, 6);
  const customer = await person(browser, 'customer', 'E2E M7 Customer (synthetic)');
  const p = customer.page;
  const watch = watchConsole(p);
  const job = await apiJob(customer, 'Mardan');

  // 1. Best match is the default: the experienced worker with finished jobs first, and why
  await p.goto(`/job-requests/${job._id}`);
  await p.getByRole('link', { name: t('jobs.card.chooseWorker') }).first().click();
  await expect(p.getByTestId('match-lead')).toContainText(t('jobs.match.matchLead'));
  await expect(p.getByRole('combobox', { name: new RegExp(t('customerx.sort.label')) })).toHaveValue('match');
  const first = cardsOf(p).first();
  await expect(first).toContainText(best.name);
  await expect(first).toContainText('Place 1 in this list');
  await expect(first).toContainText('Does this work: Water leak repair');
  await expect(first).toContainText('Same city: Mardan');

  // 2. the nearby worker is labelled; the switch hides them, and the address keeps the choice
  await expect(cardsOf(p).filter({ hasText: near.name })).toContainText('Nearby city: Nowshera');
  await p.getByRole('switch', { name: 'Only workers in Mardan' }).click();
  await expect(cardsOf(p).filter({ hasText: near.name })).toHaveCount(0);
  await expect(p).toHaveURL(/nearby=no/);
  await expect(first).toContainText(best.name);

  // 4a. "Hear why" and "See all points" work on the card and do not open the worker's profile (the card is one big link);
  // nine rows with words, and no number for an effect
  await first.getByTestId('hear-why').click();
  await first.getByText(t('jobs.match.details')).click();
  await expect(first.locator('tbody tr').first()).toBeVisible();
  await expect(p).toHaveURL(/\/workers\?nearby=no$/);
  await expect(first.locator('tbody tr')).toHaveCount(9);
  await expect(first.locator('tr[data-factor="history"]')).toContainText('Finished 6 jobs of this kind through this platform');
  for (const effect of await first.locator('[data-effect]').allTextContents()) expect(effect).not.toMatch(/\d/);
  expect(await p.locator('main').innerText()).not.toMatch(/score|weight|%|2,?750/i);

  // 4b. "Send this job" makes a booking; nothing about matching on the worker's side
  await first.getByRole('link', { name: new RegExp(t('jobs.workers.send')) }).click();
  await expect(p.getByTestId('your-job')).toContainText(job.code);
  await p.getByRole('button', { name: t('booking.request.send') }).click();
  await expect(p).toHaveURL(/\/bookings\/[a-f0-9]{24}$/);
  const bookingId = p.url().split('/').pop();
  await best.page.goto(`/worker/jobs/${bookingId}`);
  await expect(best.page.getByTestId('from-job')).toContainText(job.code);
  expect(await best.page.locator('main').innerText()).not.toMatch(/Best match|Place \d|2,?750/);
  expect(await (await best.page.request.get(`/api/bookings/${bookingId}`)).text()).not.toMatch(/"match"|considered|2750/);
  expect(await (await p.request.get(`/api/bookings/${bookingId}`)).text()).not.toMatch(/"match"|considered/);

  // 5. the admin: the numbers of this job, and the place on the booking
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const admin = await context.newPage();
  await setLanguage(admin, 'en');
  await login(admin, E2E_ADMIN.email, E2E_ADMIN.password);
  await admin.goto('/admin/job-requests');
  await admin.getByRole('textbox', { name: t('jobs.admin.search') }).fill(job.code);
  await admin.getByRole('button', { name: t('jobs.admin.find'), exact: true }).click();
  await admin.getByRole('button', { name: `Open ${job.code}` }).click();
  const numbers = admin.getByTestId('matching-numbers');
  await expect(numbers).toContainText(t('jobs.match.admin.note'));
  await expect(numbers).toContainText('match-logistic-1');
  await expect(numbers.locator(`tr[data-worker="${best.code}"]`)).toContainText(best.name);
  await numbers.getByRole('button', { name: t('jobs.match.admin.formula') }).click();
  await expect(numbers).toContainText('match-formula-1');
  const record = (await (await admin.request.get(`/api/admin/bookings/${bookingId}`)).json()).booking.match;
  expect(record).toMatchObject({ method: 'match-logistic-1', place: 1, newWorkerPlace: false });
  watch.assertClean();
  await Promise.all([context, customer.context, best.context].map((c) => c.close()));
});

test('the new-worker place: with six or more workers a suitable new worker stands at place 5, also after a reload', async ({ browser }) => {
  test.setTimeout(240_000);
  const city = 'Quetta';
  const settled = [];
  for (let i = 1; i <= 5; i += 1) settled.push(await plumber(browser, `E2E M7 Settled ${i} (synthetic)`, { city, years: 9 + i }));
  for (const [i, w] of settled.entries()) await withHistory(w.code, 4 + i);
  const fresh = await plumber(browser, `E2E M7 Newcomer ${Date.now()} (synthetic)`, { city, years: 1 });
  const customer = await person(browser, 'customer', 'E2E M7 Customer Two (synthetic)');
  const job = await apiJob(customer, city);
  const p = customer.page;
  await p.goto(`/job-requests/${job._id}/workers`);
  const check = async () => {
    await expect(cardsOf(p)).toHaveCount(6);
    const fifth = cardsOf(p).nth(4);
    await expect(fifth).toContainText(fresh.name);
    await expect(fifth).toContainText('Place 5 in this list');
    await expect(fifth).toContainText(t('jobs.match.newBadge'));
    await expect(fifth).toContainText(t('jobs.match.newPlace'));
    await expect(p.getByText(t('jobs.match.newPlace'))).toHaveCount(1);
  };
  await check();
  await p.reload();
  await check();
  await expect(p.getByRole('switch', { name: /^Only workers in/ })).toHaveCount(0); // Quetta has no nearby city in the list
  await customer.context.close();
});

for (const lang of ['en', 'ur']) for (const mode of ['light', 'dark']) {
  test(`axe and widths: Best match and the admin's numbers in ${lang}, ${mode} mode`, async ({ browser }) => {
    test.setTimeout(240_000);
    const tl = T(lang);
    const name = `E2E Axe M7 ${lang} ${mode}`;
    const first = await plumber(browser, `${name} One (synthetic)`, { city: 'Abbottabad', years: 8 });
    await withHistory(first.code, 5);
    await plumber(browser, `${name} Two (synthetic)`, { city: 'Mansehra', availability: 'Busy', skills: ['plumb_leak'] });
    await plumber(browser, `${name} Three (synthetic)`, { city: 'Abbottabad', skills: ['plumb_pump'] });
    const customer = await person(browser, 'customer', `${name} Customer (synthetic)`);
    const job = await apiJob(customer, 'Abbottabad');
    const p = customer.page;
    await p.request.patch('/api/users/me/preferences', { data: { preferredLanguage: lang, preferredTheme: mode } });
    await setMode(p, mode);
    await setLanguage(p, lang);
    const problems = [];
    const check = async (page, label) => {
      await page.waitForLoadState('networkidle');
      const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
      problems.push(...violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${label}: ${v.id} ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`));
      for (const width of [360, 768, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        const wide = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: document.documentElement.clientWidth }));
        if (wide.scroll > wide.width) problems.push(`${label} at ${width}px: the page is ${wide.scroll}px wide`);
      }
      await page.setViewportSize({ width: 1280, height: 800 });
    };
    await p.goto(`/job-requests/${job._id}/workers`);
    await expect(p.getByTestId('match-lead')).toContainText(tl('jobs.match.matchLead'));
    await expect(p.getByRole('heading', { name: tl('jobs.match.otherTrade') })).toBeVisible();
    await p.locator('[data-testid="worker-card"] details').evaluateAll((all) => all.forEach((d) => { d.open = true; }));
    await check(p, 'Best match');
    // the button of a card stays inside the card on a small phone
    await p.setViewportSize({ width: 360, height: 740 });
    const send = cardsOf(p).first().getByRole('link', { name: new RegExp(tl('jobs.workers.send')) });
    const [button, card] = [await send.boundingBox(), await cardsOf(p).first().boundingBox()];
    expect(button.x).toBeGreaterThanOrEqual(card.x);
    expect(button.x + button.width).toBeLessThanOrEqual(card.x + card.width + 1);
    await p.goto('/help');
    await expect(p.getByRole('heading', { name: tl('jobs.guides.workerOrder.title') })).toBeVisible();
    await check(p, 'Help centre');

    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const admin = await context.newPage();
    await setLanguage(admin, lang);
    await setMode(admin, mode);
    await login(admin, E2E_ADMIN.email, E2E_ADMIN.password, lang);
    // the shared e2e admin goes back to English and light, even when this test fails
    try {
      await admin.request.patch('/api/users/me/preferences', { data: { preferredLanguage: lang, preferredTheme: mode } });
      await admin.goto('/admin/job-requests');
      await admin.getByRole('textbox', { name: tl('jobs.admin.search') }).fill(job.code);
      await admin.getByRole('button', { name: tl('jobs.admin.find'), exact: true }).click();
      await admin.getByRole('button', { name: tl('jobs.admin.open', { code: job.code }) }).click();
      await expect(admin.getByTestId('matching-numbers').locator('table')).toBeVisible();
      await check(admin, 'admin numbers');
    } finally {
      await admin.request.patch('/api/users/me/preferences', { data: { preferredLanguage: 'en', preferredTheme: 'light' } });
    }
    expect(problems).toEqual([]);
    await Promise.all([context, customer.context].map((c) => c.close()));
  });
}
