// Module 8 end to end: the sealed work record.
//   1. an offer, the worker hears everything and agrees; both see the agreement and its seal
//   2. photos before and after from both; a stranger cannot open one; "Work done"; the record page shows every step
//   3. the receipt link opens without a login and matches; after a raw change of the price in the test database the same link shows
//      the problem, the record page names the price, and the admin's "Check now" finds the booking
//   4. a reported photo is removed by the admin; the record says so and stays sealed
//   5. a booking without a price works as before
//   6. axe (WCAG 2.2 AA) and "no sideways scrolling" at 360, 768 and 1280 px, in English and Urdu, light and dark
// Synthetic accounts, the e2e database only. Every amount and every picture is synthetic test data.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import mongoose from '../../backend/node_modules/mongoose/index.js';
import { E2E_MONGO_URI } from '../playwright.config.js';
import { T, arrive, login, makeJpeg, readyWorker, registerUser, setLanguage, setMode, skipTour, uniqueEmail, watchConsole } from './helpers.js';
import { E2E_ADMIN } from './accounts.js';

const t = T('en');
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const phone = () => `0300${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
const pktDay = (offset = 0) => new Date(Date.now() + 5 * 3600e3 + offset * 864e5).toISOString().slice(0, 10);
const PRICE = { amount: 2500, unit: 'job', duration: 'few_hours' };

let db;
test.beforeAll(async () => {
  const { hostname, pathname } = new URL(E2E_MONGO_URI.replace(/^mongodb:/, 'http:'));
  if (!['127.0.0.1', 'localhost'].includes(hostname) || !pathname.endsWith('_e2e')) throw new Error('only the local e2e database');
  db = await mongoose.createConnection(E2E_MONGO_URI, { serverSelectionTimeoutMS: 5000 }).asPromise();
});
test.afterAll(() => db?.close());
const bookingInDb = (id) => db.collection('bookings').findOne({ _id: new mongoose.Types.ObjectId(id) });

async function newWorker(browser, name) {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await setLanguage(page, 'en');
  const made = await readyWorker(page, { name, bio: `Synthetic e2e worker m8 ${Date.now()}` });
  expect((await page.request.put('/api/workers/me', { data: { phone: phone(), city: 'Islamabad' } })).ok()).toBe(true);
  const code = (await (await page.request.get('/api/workers/me')).json()).workerIdCode;
  await page.goto('/worker');
  await skipTour(page);
  return { context, page, ...made, code };
}
async function newCustomer(browser, name) {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await setLanguage(page, 'en');
  return { context, page, ...(await registerUser(page, { role: 'customer', name, email: uniqueEmail('e2e.m8.customer'), phone: phone() })) };
}
async function openAdmin(browser, { lang = 'en', mode = 'light' } = {}) {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await setLanguage(page, lang);
  await setMode(page, mode);
  await login(page, E2E_ADMIN.email, E2E_ADMIN.password, lang);
  return { context, page };
}
const close = (...people) => Promise.all(people.map((p) => p.context.close()));

const post = async (who, url, data = {}) => {
  const res = await who.page.request.post(url, { data });
  expect(res.ok(), await res.text()).toBe(true);
  return (await res.json()).booking;
};
const request = (customer, worker, extra = {}) => post(customer, '/api/bookings', {
  workerIdCode: worker.code, skillId: 'elec_wiring', preferredDate: pktDay(1), timeSlot: 'morning', city: 'Islamabad', area: 'G-9 Markaz', description: 'E2E synthetic job.', ...extra,
});
async function agreedBooking(customer, worker) {
  const b = await request(customer, worker, { offer: PRICE });
  await post(worker, `/api/bookings/${b._id}/accept`);
  await post(worker, `/api/bookings/${b._id}/terms/agree`, { version: 1 });
  return b;
}
async function apiPhoto(who, id, stage, seed) {
  const res = await who.page.request.post(`/api/bookings/${id}/photos`, { multipart: { stage, consent: 'true', image: await makeJpeg(who.page, seed) } });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).booking.workPhotos.at(-1);
}
const nameOf = (stage, n, by) => t('record.photos.alt', { stage: t(`record.photos.${stage}`), n, by: t(`wage.terms.by.${by}`) });

// Adds a photo with the website's own window.
async function addPhoto(page, stage, seed, { first = true } = {}) {
  await page.getByTestId('photos-card').getByRole('button', { name: t('record.photos.addTo', { stage: t(`record.photos.${stage}`) }) }).click();
  const dialog = page.getByRole('dialog', { name: t(`record.photos.${stage}`) });
  await expect(dialog).toContainText(t('record.photos.privacy'));
  await dialog.locator('input[type=file]').first().setInputFiles(await makeJpeg(page, seed));
  if (first) await dialog.getByRole('checkbox', { name: t('record.photos.consent') }).check();
  await dialog.getByRole('button', { name: t('record.photos.save') }).click();
  await expect(dialog).toHaveCount(0);
}

test('offer -> hear everything -> agree -> photos -> Work done -> the record page shows every step', async ({ browser }) => {
  test.setTimeout(180_000);
  const worker = await newWorker(browser, `E2E Record Worker ${Date.now()} (synthetic)`);
  const customer = await newCustomer(browser, 'E2E Record Customer (synthetic)');
  const watches = [watchConsole(worker.page), watchConsole(customer.page)];
  // a voice that only writes down what it is asked to say (the test browser has none)
  await worker.page.addInitScript(() => {
    window.spoken = [];
    const voice = { lang: 'en-US', name: 'Test English', localService: true, default: true, voiceURI: 'test-en' };
    const synth = { getVoices: () => [voice], speak: (u) => { window.spoken.push(u.text); setTimeout(() => u.onend?.(), 5); }, cancel() {}, pause() {}, resume() {}, addEventListener() {}, removeEventListener() {}, speaking: false, pending: false, paused: false };
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  });

  // the customer offers a price: before Send the page says what is offered and that sending means "yes"
  await customer.page.goto(`/workers/${worker.code}/request`);
  await customer.page.getByRole('button', { name: t('wage.offer.open') }).click();
  await customer.page.getByRole('textbox', { name: t('wage.form.amount.job') }).fill('2500');
  await customer.page.locator('label:has(input[name=offer-duration][value=few_hours])').click();
  await customer.page.getByLabel(/^Area or sector/).fill('G-9 Markaz');
  await customer.page.getByRole('textbox', { name: t('booking.request.description') }).fill('The socket in the hall is loose.');
  await expect(customer.page.getByTestId('offer-read-back')).toContainText(t('record.agreement.sendMeansYes'));
  await customer.page.getByRole('button', { name: t('booking.request.send') }).click();
  await expect(customer.page).toHaveURL(/\/bookings\/[a-f0-9]{24}$/);
  const id = customer.page.url().split('/').pop();
  await expect(customer.page.getByTestId('agreement-card')).toContainText(t('record.agreement.none'));

  // the worker accepts, opens the Agree window: work, day, place, price in lines, and one button reads all of it
  await post(worker, `/api/bookings/${id}/accept`);
  const w = worker.page;
  await w.goto(`/worker/jobs/${id}`);
  await w.getByTestId('terms-summary').getByRole('button', { name: t('wage.terms.agree') }).click();
  const agree = w.getByRole('dialog', { name: t('wage.terms.agreeTitle') });
  for (const text of ['House wiring', 'G-9 Markaz, Islamabad']) await expect(agree.getByTestId('agreement-lines')).toContainText(text);
  await expect(agree).toContainText(t('record.agreement.notLegal'));
  await agree.getByRole('button', { name: t('record.agreement.hearAll') }).click();
  await expect.poll(() => w.evaluate(() => window.spoken.join(' '))).toMatch(/House wiring.*G-9 Markaz.*2,500 rupees.*Written: The socket in the hall is loose\./s);
  await agree.getByRole('button', { name: t('wage.terms.agree') }).click();
  await expect(w.getByTestId('agreement-card')).toContainText('Version 1, agreed on');
  await customer.page.reload();
  for (const page of [w, customer.page]) await expect(page.getByTestId('agreement-card').getByTestId('seal-line')).toContainText(/^\s*Sealed on /);

  // photos: before (both) and after (the worker), with the privacy words and the consent
  await addPhoto(customer.page, 'before', 1);
  await addPhoto(w, 'before', 2);
  await addPhoto(w, 'after', 3, { first: false });
  await customer.page.reload();
  const card = customer.page.getByTestId('photos-card');
  await expect(card.getByRole('img', { name: nameOf('before', 2, 'worker') })).toBeVisible();
  await expect(card.getByRole('img', { name: nameOf('after', 1, 'worker') })).toBeVisible();
  const src = await card.getByRole('img', { name: nameOf('before', 1, 'customer') }).getAttribute('src');
  // a stranger, a visitor and the admin (no dispute, no report) get the same 404 or a login demand, never the picture
  const stranger = await newCustomer(browser, 'E2E Stranger (synthetic)');
  expect((await stranger.page.request.get(src)).status()).toBe(404);
  expect((await stranger.page.request.get(`/api/bookings/${id}/record`)).status()).toBe(404);
  const admin = await openAdmin(browser);
  expect((await admin.page.request.get(src)).status()).toBe(404);
  const visitor = await browser.newContext();
  expect((await visitor.request.get(new URL(src, customer.page.url()).href)).status()).toBe(401);
  await visitor.close();

  // "Work done" by both, a confirmed payment, then the record
  await arrive(worker, id);
  await post(worker, `/api/bookings/${id}/confirm-done`);
  await post(customer, `/api/bookings/${id}/confirm-done`);
  const paid = await post(customer, `/api/bookings/${id}/payments`, { kind: 'final', amount: 2500, method: 'cash', paidOn: pktDay(0) });
  await post(worker, `/api/bookings/${id}/payments/${paid.payments[0]._id}/confirm`);
  await customer.page.goto(`/bookings/${id}`);
  await customer.page.getByRole('link', { name: t('record.open') }).click();
  await expect(customer.page).toHaveURL(`/bookings/${id}/record`);
  const record = customer.page.getByTestId('work-record');
  await expect(record.getByTestId('record-check')).toContainText(t('record.seal.ok'));
  for (const text of ['Price offered by the customer', 'Price agreed, version 1', 'Photo from before the work, added by the customer', 'Photo from after the work, added by the worker', 'The worker pressed "Work done"', 'The customer pressed "Work done"', 'The booking was closed', 'Payment confirmed', t('record.receipt.title')]) await expect(record).toContainText(text);
  expect(await record.textContent()).not.toMatch(/03\d{9}/); // no phone number in a record
  await w.goto(`/worker/jobs/${id}/record`);
  await expect(w.getByTestId('record-check')).toContainText(t('record.seal.ok'));
  watches.forEach((x) => x.assertClean());
  await close(worker, customer, stranger, admin);
});

test('the receipt: matches without a login; after a change in the database the link, the record page and "Check now" show it', async ({ browser }) => {
  test.setTimeout(180_000);
  const worker = await newWorker(browser, `E2E Receipt Worker ${Date.now()} (synthetic)`);
  const customer = await newCustomer(browser, 'E2E Receipt Customer (synthetic)');
  const b = await agreedBooking(customer, worker);
  await customer.page.goto(`/bookings/${b._id}/record`);
  const send = customer.page.getByRole('link', { name: t('record.receipt.whatsapp') });
  const message = new URL(await send.getAttribute('href')).searchParams.get('text');
  expect(message).toContain(b.code);
  expect(message).not.toMatch(/2,?500|Receipt Worker|Receipt Customer|03\d{9}/); // only the booking number and the link
  const link = new URL(message.slice(message.indexOf('http')));
  expect(link.pathname + link.search).toBe('/check');

  const context = await browser.newContext({ reducedMotion: 'reduce' }); // another phone, no login
  const anybody = await context.newPage();
  await setLanguage(anybody, 'en');
  const asked = [];
  anybody.on('request', (r) => { if (r.isNavigationRequest()) asked.push(r.url()); });
  const check = async () => { await anybody.goto('about:blank'); await anybody.goto(`/check${link.hash}`); return anybody.getByTestId('check-answer'); };
  await expect(await check()).toHaveAttribute('data-result', 'match');
  await expect(anybody.getByTestId('check-answer')).toContainText(t('record.check.match'));
  expect(asked.filter((u) => u.includes('/check')).every((u) => !u.split('#')[0].includes('BK-'))).toBe(true);
  // from paper: the three things of the printed page
  const paper = customer.page.getByTestId('receipt-paper').locator('dd');
  const [code, step, short] = [await paper.nth(0).textContent(), await paper.nth(1).textContent(), await paper.nth(2).textContent()];
  await anybody.goto('/check');
  await anybody.getByRole('textbox', { name: t('wage.record.code') }).fill(code);
  await anybody.getByRole('textbox', { name: t('record.receipt.step') }).fill(step);
  await anybody.getByRole('textbox', { name: t('record.receipt.code') }).fill(short.toLowerCase());
  await anybody.getByRole('region', { name: t('record.check.paper') }).or(anybody.getByRole('form', { name: t('record.check.paper') })).getByRole('button', { name: t('record.check.button') }).click();
  await expect(anybody.getByTestId('check-answer')).toHaveAttribute('data-result', 'match');

  // somebody with access to the database makes the agreed price higher
  const before = await bookingInDb(b._id);
  await db.collection('bookings').updateOne({ _id: before._id }, { $set: { 'terms.agreed.amount': 4000, 'terms.agreed.total': 4000 } });
  await expect(await check()).toHaveAttribute('data-result', 'problem');
  await expect(anybody.getByTestId('check-answer')).toContainText(t('record.check.problem'));
  await customer.page.reload();
  await expect(customer.page.getByTestId('record-check')).toHaveAttribute('data-state', 'changed');
  await expect(customer.page.getByTestId('record-check')).toContainText('the price');
  const admin = await openAdmin(browser);
  await admin.page.goto('/admin/records');
  await admin.page.getByRole('button', { name: t('record.admin.checkNow') }).click();
  const found = admin.page.getByTestId('check-result').getByRole('listitem').filter({ hasText: b.code });
  await expect(found).toContainText(t('record.admin.state.changed'));
  await expect(found).toContainText('the price');
  await found.getByRole('button', { name: t('record.admin.openBooking', { code: b.code }) }).click();
  await expect(admin.page.getByRole('dialog').getByTestId('record-check')).toHaveAttribute('data-state', 'changed');
  // the old price back: the record is right again (the check changes and repairs nothing by itself)
  await db.collection('bookings').updateOne({ _id: before._id }, { $set: { terms: before.terms } });
  await expect(await check()).toHaveAttribute('data-result', 'match');
  await context.close();
  await close(worker, customer, admin);
});

test('a reported photo: the admin looks at it and removes it; the record says so and stays sealed', async ({ browser }) => {
  test.setTimeout(150_000);
  const worker = await newWorker(browser, `E2E Report Worker ${Date.now()} (synthetic)`);
  const customer = await newCustomer(browser, 'E2E Report Customer (synthetic)');
  const b = await agreedBooking(customer, worker);
  const photo = await apiPhoto(worker, b._id, 'before', 21);
  await customer.page.goto(`/bookings/${b._id}`);
  await customer.page.getByRole('button', { name: `${t('record.photos.report')}: ${nameOf('before', 1, 'worker')}` }).click();
  const dialog = customer.page.getByRole('dialog', { name: t('record.photos.report') });
  await dialog.locator('label:has(input[name=photo-reason][value=person_visible])').click();
  await dialog.getByRole('button', { name: t('record.photos.reportSend') }).click();
  await expect(customer.page.getByTestId('photos-card')).toContainText(t('record.photos.reported'));

  const admin = await openAdmin(browser);
  await admin.page.goto('/admin/records');
  const item = admin.page.getByRole('region', { name: t('record.admin.reports') }).getByRole('listitem').filter({ hasText: b.code });
  await expect(item).toContainText('Reported by the customer: A person can be seen');
  await item.getByRole('button', { name: new RegExp(`^${t('record.admin.show')}`) }).click();
  await expect.poll(() => item.getByRole('img', { name: nameOf('before', 1, 'worker') }).evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  expect(await db.collection('auditlogs').countDocuments({ action: 'workphoto.viewed', 'details.photo': photo._id })).toBe(1);
  await item.getByRole('button', { name: new RegExp(`^${t('record.admin.remove')}`) }).click();
  const decide = admin.page.getByRole('dialog', { name: t('record.admin.removeTitle') });
  await decide.getByRole('textbox').fill('Synthetic test: a face can be seen.');
  await decide.getByRole('button', { name: t('record.admin.remove') }).click();
  await expect(item).toHaveCount(0);

  await worker.page.goto(`/worker/jobs/${b._id}/record`);
  const record = worker.page.getByTestId('work-record');
  await expect(record).toContainText(t('record.photos.removedBy.admin'));
  await expect(record).toContainText(t('record.steps.photo_removed'));
  await expect(record.getByTestId('record-check')).toHaveAttribute('data-state', 'sealed');
  expect((await worker.page.request.get(`/api/bookings/${b._id}/photos/${photo._id}/file`)).status()).toBe(404);
  await close(worker, customer, admin);
});

test('a booking without a price works as before: no agreement, both press "Work done", the review opens', async ({ browser }) => {
  test.setTimeout(150_000);
  const worker = await newWorker(browser, `E2E No Price Worker ${Date.now()} (synthetic)`);
  const customer = await newCustomer(browser, 'E2E No Price Customer (synthetic)');
  const b = await request(customer, worker);
  await worker.page.goto('/worker/requests');
  await worker.page.getByTestId('booking-card').first().getByRole('button', { name: t('booking.action.accept') }).click();
  await expect.poll(async () => (await bookingInDb(b._id)).status).toBe('accepted');
  await customer.page.goto(`/bookings/${b._id}`);
  await expect(customer.page.getByTestId('agreement-card')).toContainText(t('record.agreement.none'));
  await arrive(worker, b._id);
  await post(worker, `/api/bookings/${b._id}/confirm-done`);
  await post(customer, `/api/bookings/${b._id}/confirm-done`);
  await customer.page.reload();
  await expect(customer.page.getByTestId('agreement-card')).toContainText(t('record.agreement.noneRecord'));
  await expect(customer.page.getByRole('link', { name: t('booking.action.rate') }).first()).toBeVisible();
  await customer.page.goto(`/bookings/${b._id}/record`);
  await expect(customer.page.getByTestId('record-check')).toHaveAttribute('data-state', 'sealed'); // "Work done" and the end have their seals
  await close(worker, customer);
});

for (const lang of ['en', 'ur']) for (const mode of ['light', 'dark']) {
  test(`axe and widths: the record, photos, the receipt check and the admin page in ${lang}, ${mode} mode`, async ({ browser }) => {
    test.setTimeout(240_000);
    const tl = T(lang);
    const worker = await newWorker(browser, `E2E Axe M8 ${lang} ${mode} (synthetic)`);
    const customer = await newCustomer(browser, `E2E Axe M8 Customer ${lang} (synthetic)`);
    const b = await agreedBooking(customer, worker);
    await apiPhoto(customer, b._id, 'before', 31);
    const photo = await apiPhoto(worker, b._id, 'before', 32);
    expect((await customer.page.request.post(`/api/bookings/${b._id}/photos/${photo._id}/report`, { data: { reason: 'other' } })).ok()).toBe(true);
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
    const p = customer.page;
    await p.request.patch('/api/users/me/preferences', { data: { preferredLanguage: lang, preferredTheme: mode } });
    await setMode(p, mode);
    await setLanguage(p, lang);
    await p.goto(`/bookings/${b._id}`);
    await expect(p.getByTestId('photos-card')).toBeVisible();
    await check(p, 'booking');
    await p.getByRole('button', { name: tl('record.photos.addTo', { stage: tl('record.photos.after') }) }).click();
    await expect(p.getByRole('dialog')).toContainText(tl('record.photos.privacy'));
    await check(p, 'photo window');
    await p.goto(`/bookings/${b._id}/record`);
    await expect(p.getByTestId('record-check')).toContainText(tl('record.seal.ok'));
    const message = new URL(await p.getByRole('link', { name: tl('record.receipt.whatsapp') }).getAttribute('href')).searchParams.get('text');
    await check(p, 'record');
    await p.goto(`/check${new URL(message.slice(message.indexOf('http')).trim()).hash}`);
    await expect(p.getByTestId('check-answer')).toContainText(tl('record.check.match'));
    await check(p, 'check answer');
    await p.getByRole('button', { name: tl('record.check.again') }).click();
    await check(p, 'check form');

    const admin = await openAdmin(browser, { lang, mode });
    try { // the shared e2e admin goes back to English and light, even when this test fails
      await admin.page.request.patch('/api/users/me/preferences', { data: { preferredLanguage: lang, preferredTheme: mode } });
      await admin.page.goto('/admin/records');
      await admin.page.getByRole('button', { name: tl('record.admin.checkNow') }).click();
      await expect(admin.page.getByTestId('check-result')).toBeVisible();
      await check(admin.page, 'admin records');
      // the space for photos: the used number stands directly left of "MB" when the unit follows it, also inside Urdu words
      const space = admin.page.getByText(/^\u200e?\d.* MB$/);
      await expect(space).toHaveCount(1);
      expect(await space.evaluate((el) => {
        const node = el.firstChild;
        const mb = node.data.indexOf('MB');
        const left = (from, to) => { const range = document.createRange(); range.setStart(node, from); range.setEnd(node, to); return range.getBoundingClientRect().left; };
        return left(mb - 2, mb - 1) < left(mb, mb + 2);
      }), `${lang}: "1 MB" is drawn as "MB 1"`).toBe(true);
    } finally {
      await admin.page.request.patch('/api/users/me/preferences', { data: { preferredLanguage: 'en', preferredTheme: 'light' } });
    }
    expect(problems).toEqual([]);
    await close(worker, customer, admin);
  });
}
