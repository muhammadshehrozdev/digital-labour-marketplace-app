// Module 10 end to end: "I have arrived", the code of the customer, the place, without internet, the safety list, Emergency, "Tell the admin".
//   1. two people: a wrong code, the right one, "Worker did not come" is gone, "Finished for today", the next day, "Work done"
//   2. without a code, with a saved place: near, far, cannot tell; no place in any answer of the server
//   3. the browser gives no place, the customer says No and later "The worker has arrived"
//   4. five wrong codes: locked; a new code while the worker's page is open
//   5. without internet: pressed, kept, sent once when the connection is back
//   6. the website opened without internet: the saved jobs of this phone
//   7. the safety list with "Stop", "Tell the admin", the admin's answer; the other person learns nothing
//   8. the Emergency page (the links, never a call) and the ready text for the family
//   9. "I did come": the admin's case page with the card "Arrival and safety"
//  10. a booking from before the change works as before
//  11., 12. axe (WCAG 2.2 AA) and "no sideways scrolling" at 360, 768 and 1280 px for each new page, English light and Urdu dark
// Synthetic accounts and synthetic places, the e2e database only. Time is moved in the e2e DATABASE (never waited for).
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import mongoose from '../../backend/node_modules/mongoose/index.js';
import { T, login, readyWorker, registerUser, setLanguage, setMode, skipTour, startsWith, uniqueEmail, watchConsole } from './helpers.js';
import { E2E_ADMIN } from './accounts.js';

test.use({ actionTimeout: 15_000 });
const t = T('en');
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const E2E_URI = process.env.E2E_MONGO_URI || 'mongodb://127.0.0.1:27017/dlm_e2e';
const DAY = 864e5;
const phone = () => `0300${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
const pktDay = (offset = 0) => new Date(Date.now() + 5 * 3600e3 + offset * DAY).toISOString().slice(0, 10);
// a made-up place; 0.001 of a degree of latitude is about 111 m
const PLACE = { latitude: 33.6, longitude: 73.1 };
const away = (metres) => ({ latitude: PLACE.latitude + metres / 111_195, longitude: PLACE.longitude });

// Refuses anything but a local *_e2e database, like global-setup.js.
async function inDb(work) {
  const { hostname, pathname } = new URL(E2E_URI.replace(/^mongodb:/, 'http:'));
  if (!['127.0.0.1', 'localhost'].includes(hostname) || !pathname.endsWith('_e2e')) throw new Error('e2e database only');
  const conn = await mongoose.createConnection(E2E_URI, { serverSelectionTimeoutMS: 5000 }).asPromise();
  try { return await work(conn); } finally { await conn.close(); }
}
const oid = (id) => new mongoose.Types.ObjectId(id);
const startHoursAgo = (id, hours) => inDb((db) => db.collection('bookings').updateOne({ _id: oid(id) }, { $set: { scheduledStart: new Date(Date.now() - hours * 3600e3) } }));
// The first day of work becomes yesterday (its seals then no longer fit; this test does not look at them).
const dayBefore = (id) => inDb(async (db) => {
  const visit = await db.collection('jobvisits').findOne({ booking: oid(id) });
  const back = (value) => (value ? new Date(value.getTime() - DAY) : value);
  const [d] = visit.days;
  const days = [{ ...d, day: pktDay(-1), arrival: { ...d.arrival, at: back(d.arrival.at), pressedAt: back(d.arrival.pressedAt), provenAt: back(d.arrival.provenAt) }, end: { ...d.end, at: back(d.end.at), pressedAt: back(d.end.pressedAt) } }];
  await db.collection('jobvisits').updateOne({ _id: visit._id }, { $set: { days } });
  await db.collection('bookings').updateOne({ _id: oid(id) }, { $set: { preferredDate: pktDay(-1), 'checkIn.firstAt': days[0].arrival.at, 'checkIn.lastDay': pktDay(-1), 'checkIn.provenDay': pktDay(-1) } });
});

async function newWorker(browser, name, { options = {}, contact } = {}) {
  const context = await browser.newContext({ reducedMotion: 'reduce', ...options });
  const page = await context.newPage();
  await setLanguage(page, 'en');
  const made = await readyWorker(page, { name, bio: `Synthetic e2e worker m10 ${Date.now()}` });
  expect((await page.request.put('/api/workers/me', { data: { phone: phone(), city: 'Islamabad', ...(contact ? { emergencyContact: contact } : {}) } })).ok()).toBe(true);
  const code = (await (await page.request.get('/api/workers/me')).json()).workerIdCode;
  await page.goto('/worker');
  await skipTour(page);
  return { context, page, ...made, code };
}
async function newCustomer(browser, name) {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await setLanguage(page, 'en');
  return { context, page, ...(await registerUser(page, { role: 'customer', name, email: uniqueEmail('e2e.m10.customer'), phone: phone() })) };
}
const pair = async (browser, what, options) => [await newWorker(browser, `E2E ${what} Worker ${Date.now()} (synthetic)`, options), await newCustomer(browser, `E2E ${what} Customer (synthetic)`)];
async function openAdmin(browser, { lang = 'en', mode = 'light' } = {}) {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await setLanguage(page, lang);
  await setMode(page, mode);
  await login(page, E2E_ADMIN.email, E2E_ADMIN.password, lang);
  await page.request.patch('/api/users/me/preferences', { data: { preferredLanguage: lang, preferredTheme: mode } });
  return { context, page };
}
const close = (...people) => Promise.all(people.map((p) => p.context.close()));
const call = async (who, url, data = {}) => {
  const res = await who.page.request.post(url, { data });
  expect(res.ok(), await res.text()).toBe(true);
  return res.json();
};
const post = async (who, url, data) => (await call(who, `/api/bookings/${url}`, data)).booking;
const read = async (who, id) => (await (await who.page.request.get(`/api/bookings/${id}`)).json()).booking;

// An accepted job of today.
async function job(customer, worker, area = 'G-9 Markaz') {
  const b = await post(customer, '', { workerIdCode: worker.code, skillId: 'elec_wiring', preferredDate: pktDay(0), timeSlot: 'any', city: 'Islamabad', area, description: 'E2E synthetic job.' });
  await post(worker, `${b._id}/accept`);
  return b;
}
const finish = async (customer, worker, id) => { await post(worker, `${id}/confirm-done`); await post(customer, `${id}/confirm-done`); };

// --- the website's own steps ---
const flow = (page) => page.getByTestId('arrive-flow');
const pick = (scope, name, value) => scope.locator(`label:has(input[name=${name}][value=${value}])`).click();
const next = (scope) => scope.getByRole('button', { name: t('cases.step.next') }).click();
const writeCode = async (page, code) => { await flow(page).getByRole('textbox', { name: t('visits.flow.codeLabel') }).fill(code); await next(flow(page)); };
const wrong = (code, n = 1) => String((Number(code) + n) % 10000).padStart(4, '0');
async function withoutCode(page, reason, place) {
  await flow(page).getByRole('button', { name: t('visits.flow.noCode') }).click();
  await pick(flow(page), 'no-code', reason);
  await next(flow(page));
  await expect(flow(page)).toContainText(t('visits.flow.placeHint')); // why, before the browser is asked
  await pick(flow(page), 'place-ask', place);
  await next(flow(page));
}
const day = (page) => page.getByTestId('visit-day').first();

test('a wrong code, the right code, "did not come" is gone, the day ends, the next day, Work done', async ({ browser }) => {
  test.setTimeout(150_000);
  const [worker, customer] = await pair(browser, 'Arrive');
  const b = await job(customer, worker);
  await startHoursAgo(b._id, 3);
  const [w, c] = [worker.page, customer.page];
  const watch = watchConsole(c);

  await c.goto(`/bookings/${b._id}`);
  await expect(c.getByRole('button', { name: t('booking.action.noShow') })).toBeVisible();
  await expect(c.getByTestId('arrival-code')).toContainText(t('visits.customer.codeHint'));
  const code = (await c.getByTestId('arrival-code').locator('p[dir=ltr]').innerText()).trim();
  expect(code).toMatch(/^\d{4}$/);
  await expect(c.getByRole('link', { name: t('visits.customer.share') })).toHaveAttribute('href', new RegExp(`^https://wa\\.me/\\?text=.*${code}`));

  // "Work done" is not there yet, and the worker's page never holds the code
  await w.goto(`/worker/jobs/${b._id}`);
  await expect(w.getByText(t('visits.needed'))).toBeVisible();
  await expect(w.getByRole('button', { name: t('booking.action.workDone') })).toHaveCount(0);
  expect(JSON.stringify(await read(worker, b._id))).not.toContain(`"${code}"`);
  await w.getByRole('link', { name: t('visits.arrive') }).click();
  await writeCode(w, wrong(code));
  await expect(flow(w)).toContainText(t('errors.CODE_WRONG', { n: 4 }));
  await writeCode(w, code);
  await expect(flow(w).getByRole('heading', { name: t('visits.flow.result.confirmed') })).toBeVisible();

  await c.reload();
  await expect(c.getByText(t('visits.customer.today'))).toBeVisible();
  await expect(c.getByTestId('arrival-code')).toHaveCount(0); // it was used
  await expect(c.getByRole('button', { name: t('booking.action.noShow') })).toHaveCount(0);
  const refused = await c.request.post(`/api/bookings/${b._id}/no-show`, { data: {} });
  expect([refused.status(), (await refused.json()).code]).toEqual([400, 'NO_SHOW_ARRIVED']);

  // "Finished for today", then the next day with another code
  await w.goto(`/worker/jobs/${b._id}`);
  await w.getByTestId('worker-visit').getByRole('button', { name: t('visits.endDay') }).click();
  await w.getByRole('dialog').getByRole('button', { name: t('visits.endDay') }).click();
  await expect(w.getByText(t('visits.ended'))).toBeVisible();
  await expect(day(w)).toContainText(/Arrived: .*Finished: .*At work: 0 h \d+ min/);
  await dayBefore(b._id);
  await c.reload();
  const second = (await c.getByTestId('arrival-code').locator('p[dir=ltr]').innerText()).trim();
  await w.reload();
  await w.getByRole('link', { name: t('visits.arrive') }).click();
  await writeCode(w, second);
  await expect(flow(w).getByRole('heading', { name: t('visits.flow.result.confirmed') })).toBeVisible();
  await w.goto(`/worker/jobs/${b._id}`);
  await expect(w.getByTestId('visit-day')).toHaveCount(2);
  await w.getByRole('button', { name: t('booking.action.workDone') }).click();
  await w.getByRole('dialog').getByRole('button', { name: t('booking.action.workDone') }).click();
  await expect(w.getByText(t('booking.done.confirmed'))).toBeVisible();
  await expect(w.getByTestId('visit-day').first()).toContainText('Finished:'); // "Work done" ends the day too
  await c.reload();
  await c.getByRole('button', { name: t('booking.action.workDone') }).click();
  await c.getByRole('dialog').getByRole('button', { name: t('booking.action.workDone') }).click();
  await expect(c.getByText(t('booking.status.completed')).first()).toBeVisible();
  watch.assertClean();
  await close(worker, customer);
});

test('without a code, next to a saved place: near, far, cannot tell; no place in any answer', async ({ browser }) => {
  test.setTimeout(180_000);
  const [worker, customer] = await pair(browser, 'Place');
  const [w, c] = [worker.page, customer.page];
  for (const who of [worker, customer]) await who.context.grantPermissions(['geolocation']);
  await customer.context.setGeolocation({ ...PLACE, accuracy: 20 });
  for (const [result, reading] of [['near', { ...away(60), accuracy: 30 }], ['far', { ...away(5000), accuracy: 30 }], ['unclear', { ...away(150), accuracy: 900 }]]) {
    const b = await job(customer, worker, `Street ${result}`);
    await c.goto(`/bookings/${b._id}`);
    const box = c.getByTestId('save-place');
    await box.getByRole('button', { name: t('visits.customer.place.save') }).click();
    await expect(box).toContainText(t('visits.customer.place.question'));
    await box.getByRole('button', { name: t('visits.customer.place.yes') }).click();
    await expect(box).toContainText(t('visits.customer.place.saved'));

    await worker.context.setGeolocation(reading);
    await w.goto(`/worker/jobs/${b._id}/arrive`);
    await withoutCode(w, 'nobody_home', 'yes');
    await expect(flow(w).getByRole('heading', { name: t(`visits.flow.result.${result}`) })).toBeVisible();
    await expect(flow(w)).toContainText(t('visits.flow.asked'));

    // the customer reads that it is not confirmed, never "near" or "far"; no number of a place reaches anybody
    await c.reload();
    await expect(day(c)).toHaveAttribute('data-proof', result === 'near' ? 'place' : 'word');
    for (const who of [worker, customer]) expect(JSON.stringify(await read(who, b._id))).not.toMatch(/33\.6|73\.1|"lat"|"lon"|accuracy|radius/);
    if (result !== 'near') await expect(c.getByTestId('customer-visit')).not.toContainText(/\bfar\b/);
    await finish(customer, worker, b._id);
    expect(await inDb(async (db) => (await db.collection('jobvisits').findOne({ booking: oid(b._id) })).place ?? null), 'the saved place is deleted with the end of the job').toBeNull();
  }
  await close(worker, customer);
});

test('the browser gives no place, the customer says No, later "The worker has arrived"', async ({ browser }) => {
  test.setTimeout(120_000);
  const [worker, customer] = await pair(browser, 'No place');
  const b = await job(customer, worker);
  const [w, c] = [worker.page, customer.page];
  await w.goto(`/worker/jobs/${b._id}/arrive`);
  await withoutCode(w, 'refuses', 'yes'); // this browser was not allowed to look
  await expect(flow(w).getByRole('heading', { name: t('visits.flow.result.word') })).toBeVisible();
  await expect(flow(w)).toContainText(new RegExp(`${t('visits.flow.denied')}|${t('visits.flow.failed')}`));

  await c.goto('/notifications');
  await expect(c.getByText(t('visits.notify.worker_arrived.please_confirm.title')).first()).toBeVisible();
  await c.goto(`/bookings/${b._id}`);
  await c.getByTestId('arrival-question').getByRole('button', { name: t('visits.customer.no') }).click();
  await expect(c.getByText(t('visits.customer.afterNo'))).toBeVisible();
  await w.goto(`/worker/jobs/${b._id}`);
  await expect(day(w)).toContainText(t('visits.said.no'));
  await expect(w.getByRole('button', { name: t('booking.action.workDone') })).toBeVisible(); // a No locks nobody out

  await c.getByRole('button', { name: t('visits.customer.arrived') }).click();
  await c.getByRole('dialog').getByRole('button', { name: t('visits.customer.yes') }).click();
  await expect(day(c)).toHaveAttribute('data-proof', 'customer');
  await w.reload();
  await expect(day(w)).toContainText(t('visits.proof.customer'));
  await close(worker, customer);
});

test('five wrong codes: locked; the customer makes a new one while the worker\'s page is open', async ({ browser }) => {
  test.setTimeout(120_000);
  const [worker, customer] = await pair(browser, 'Tries');
  const b = await job(customer, worker);
  const [w, c] = [worker.page, customer.page];
  const { visit } = await read(customer, b._id);
  await w.goto(`/worker/jobs/${b._id}/arrive`);
  for (let n = 1; n <= 4; n += 1) {
    await writeCode(w, wrong(visit.code, n));
    await expect(flow(w)).toContainText(t('errors.CODE_WRONG', { n: 5 - n }));
  }
  await writeCode(w, wrong(visit.code, 5));
  await expect(flow(w)).toContainText(t('errors.CODE_LOCKED'));
  await writeCode(w, visit.code); // now the right one does not help any more
  await expect(flow(w)).toContainText(t('errors.CODE_LOCKED'));

  await c.goto(`/bookings/${b._id}`);
  await expect(c.getByTestId('arrival-code')).toContainText(t('visits.customer.locked'));
  await c.getByRole('button', { name: t('visits.customer.newCode') }).click();
  await expect(c.getByText(t('visits.customer.newCodeDone'))).toBeVisible();
  const fresh = (await c.getByTestId('arrival-code').locator('p[dir=ltr]').innerText()).trim();
  expect(fresh).not.toBe(visit.code);
  await writeCode(w, fresh); // the same page, still open
  await expect(flow(w).getByRole('heading', { name: t('visits.flow.result.confirmed') })).toBeVisible();
  await close(worker, customer);
});

test('without internet: the arrival is kept in the phone and sent once when the connection is back', async ({ browser }) => {
  test.setTimeout(120_000);
  const [worker, customer] = await pair(browser, 'Offline');
  const b = await job(customer, worker);
  const { visit } = await read(customer, b._id);
  const w = worker.page;
  await w.goto(`/worker/jobs/${b._id}/arrive`);
  await expect(flow(w)).toBeVisible();
  await worker.context.setOffline(true);
  await writeCode(w, visit.code);
  await expect(flow(w).getByRole('heading', { name: t('visits.queue.saved') })).toBeVisible();
  expect((await read(customer, b._id)).visit.days).toEqual([]);

  await worker.context.setOffline(false);
  await expect.poll(async () => (await read(customer, b._id)).visit.days.length, { timeout: 20_000 }).toBe(1);
  await w.goto(`/worker/jobs/${b._id}`);
  await expect(w.getByTestId('visit-day')).toHaveCount(1);
  await expect(day(w)).toHaveAttribute('data-proof', 'code');
  expect(await w.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('dlm.visits.')).map((k) => localStorage.getItem(k)).filter((v) => v && v !== '[]'))).toEqual([]); // nothing stays behind
  await close(worker, customer);
});

test('the website opened without internet: the saved jobs, the arrival is kept and sent later', async ({ browser }) => {
  test.setTimeout(150_000);
  const [worker, customer] = await pair(browser, 'Cold start', { options: { serviceWorkers: 'allow' } });
  const b = await job(customer, worker);
  const w = worker.page;
  await w.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => w.evaluate(async () => Boolean(await caches.match(document.querySelector('script[type=module][src]').getAttribute('src'), { ignoreVary: true }))), 'the program is stored').toBe(true);
  await w.goto('/worker/jobs');
  await expect(w.getByTestId('booking-card').first()).toBeVisible();
  await w.waitForLoadState('networkidle');

  await worker.context.setOffline(true);
  await w.goto('/worker/jobs');
  const page = w.getByTestId('offline-page');
  await expect(page.getByRole('heading', { level: 1, name: t('visits.offline.title') })).toBeVisible();
  await expect(page.getByTestId('saved-job')).toContainText(b.code);
  await page.getByTestId('saved-job').getByRole('button', { name: t('visits.arrive') }).click();
  await withoutCode(w, 'phone_off', 'no');
  await expect(flow(w).getByRole('heading', { name: t('visits.queue.saved') })).toBeVisible();
  // Emergency opens without internet too
  await page.getByRole('link', { name: t('safety.emergency.title') }).click();
  await expect(w.getByTestId('emergency-numbers').getByRole('link')).toHaveCount(3);

  await worker.context.setOffline(false);
  await expect.poll(async () => (await read(customer, b._id)).visit.days.length, { timeout: 40_000 }).toBe(1);
  await close(worker, customer);
});

test('the safety list: "Stop", "Tell the admin", the answer of the admin; the other person learns nothing', async ({ browser }) => {
  test.setTimeout(150_000);
  const [worker, customer] = await pair(browser, 'Safety');
  const b = await job(customer, worker);
  const w = worker.page;
  await w.goto(`/worker/jobs/${b._id}/arrive`);
  await withoutCode(w, 'other', 'no');
  await flow(w).getByRole('button', { name: t('visits.list.title') }).click();
  const list = w.getByTestId('safety-list');
  await expect(list).toHaveAttribute('data-item', 'power_off');
  await pick(list, 'safety-power_off', 'not_possible');
  await next(list);
  const stop = w.getByTestId('safety-stop');
  await expect(stop.getByRole('heading', { name: t('visits.list.stop') })).toBeVisible();
  await stop.getByRole('button', { name: t('visits.list.tell') }).click();
  await expect(w).toHaveURL(/tell-admin\?kind=danger$/);
  await expect(w.getByText(t('visits.report.note'))).toBeVisible(); // not a rescue service
  const words = 'The main power cannot be switched off. [e2e]';
  await w.getByTestId('report-flow').getByRole('textbox').fill(words);
  await w.getByRole('button', { name: t('cases.send') }).click();
  await expect(w.getByTestId('report-sent')).toContainText(/SR-\d{4}-\d+/);

  const admin = await openAdmin(browser);
  const a = admin.page;
  await a.goto('/admin/safety');
  await expect(a.getByTestId('reports-count')).toContainText('1');
  const line = a.getByTestId('safety-report').filter({ hasText: words });
  await expect(line).toContainText(b.code);
  await line.getByRole('button', { name: t('visits.admin.see') }).click();
  await expect(line).toContainText(t('visits.report.status.seen'));
  await line.getByRole('button', { name: t('visits.admin.close') }).click();
  const dialog = a.getByRole('dialog');
  await pick(dialog, 'reply', 'contacted');
  await dialog.getByRole('textbox').fill('Please do not start before it is off. [e2e]');
  await dialog.getByRole('button', { name: t('visits.admin.close') }).click();
  await expect(line).toContainText(t('visits.report.status.closed'));

  await w.goto(`/worker/jobs/${b._id}`);
  await expect(w.getByTestId('safety-card')).toContainText('Please do not start before it is off. [e2e]');
  const theirs = JSON.stringify(await read(customer, b._id));
  expect(theirs).not.toMatch(/main power cannot|SR-\d{4}|do not start before/);
  await customer.page.goto(`/bookings/${b._id}`);
  await expect(customer.page.getByTestId('safety-card')).toBeVisible();
  await expect(customer.page.getByTestId('safety-report')).toHaveCount(0);
  await close(worker, customer, admin);
});

test('Emergency: three numbers for everybody, first help, and the ready text for the family', async ({ page, browser }) => {
  test.setTimeout(90_000);
  await setLanguage(page, 'en');
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: t('safety.emergency.title') }).click();
  const numbers = page.getByTestId('emergency-numbers').getByRole('link');
  await expect(numbers).toHaveCount(3);
  expect(await numbers.evaluateAll((all) => all.map((a) => a.getAttribute('href')))).toEqual(['tel:1122', 'tel:15', 'tel:1199']);
  await expect(page.getByTestId('first-help')).toHaveCount(5);
  await expect(page.getByTestId('family')).toHaveCount(0);

  const worker = await newWorker(browser, `E2E Family Worker ${Date.now()} (synthetic)`, { contact: 'Brother 0300-1234567' });
  await worker.context.grantPermissions(['geolocation']);
  await worker.context.setGeolocation({ ...PLACE, accuracy: 15 });
  await worker.context.route('https://wa.me/**', (route) => route.abort()); // never a real page
  const sent = [];
  worker.page.on('request', (r) => { if (r.url().includes('/api/')) sent.push(`${r.url()} ${r.postData() ?? ''}`); });
  await worker.page.goto('/emergency');
  await worker.page.getByTestId('family').getByRole('button', { name: t('safety.emergency.family') }).click();
  const link = worker.page.getByTestId('family').getByRole('link', { name: t('safety.emergency.familyOpen') });
  await expect(link).toHaveAttribute('href', /^https:\/\/wa\.me\/923001234567\?text=/);
  expect(decodeURIComponent(await link.getAttribute('href'))).toContain('https://www.google.com/maps?q=33.600000,73.100000');
  expect(sent.filter((s) => /33\.6|73\.1/.test(s)), 'the place never goes to our server').toEqual([]);
  await close(worker);
});

test('"I did come": the admin sees the arrivals directly under the claims', async ({ browser }) => {
  test.setTimeout(150_000);
  const [worker, customer] = await pair(browser, 'Contested');
  const b = await job(customer, worker);
  await startHoursAgo(b._id, 3);
  await call(worker, `/api/bookings/${b._id}/check-in`, { clientId: crypto.randomUUID(), noCode: 'nobody_home', readingProblem: 'denied' });
  const c = customer.page;
  await c.goto(`/bookings/${b._id}`); // the page with the code: the admin sees when it was opened
  await c.getByRole('button', { name: t('booking.action.noShow') }).click();
  await c.getByRole('dialog').getByRole('button', { name: t('booking.action.noShow') }).click();
  await expect(c.getByText(t('booking.done.noShow'))).toBeVisible();
  const w = worker.page;
  await w.goto('/worker/jobs');
  await w.getByRole('button', { name: t('booking.action.iCame') }).first().click();
  const dialog = w.getByRole('dialog', { name: t('booking.dialog.iCameTitle') });
  await dialog.getByLabel(/^What happened/).fill('I stood at the gate. [e2e]');
  await dialog.getByRole('button', { name: t('booking.action.iCame') }).click();
  await expect(w.getByText(t('booking.done.disputed'))).toBeVisible();

  const admin = await openAdmin(browser);
  const { cases } = await (await admin.page.request.get('/api/admin/cases?status=open')).json();
  await admin.page.goto(`/admin/cases/${cases.find((x) => [x.bookingCode, x.booking?.code, x.booking].includes(b.code))._id}`);
  const card = admin.page.getByTestId('admin-visit');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(t('visits.proof.word'));
  await expect(card).toContainText(t('visits.admin.card.noCode.nobody_home'));
  await expect(card).toContainText(t('visits.admin.card.explain'));
  await expect(card).toContainText(t('visits.admin.card.record.sealed'));
  await expect(card).toContainText('The customer opened the page with the present code on');
  const table = await admin.page.getByRole('table', { name: t('cases.admin.table.title') }).boundingBox();
  const missing = await admin.page.getByRole('heading', { name: t('cases.admin.missing.title') }).boundingBox();
  const at = await card.boundingBox();
  expect(at.y > table.y && at.y < missing.y).toBe(true);
  await close(worker, customer, admin);
});

test('a booking from before the change: no arrival card, "Work done" as always', async ({ browser }) => {
  test.setTimeout(90_000);
  const [worker, customer] = await pair(browser, 'Older');
  const b = await job(customer, worker);
  await inDb((db) => db.collection('bookings').updateOne({ _id: oid(b._id) }, { $unset: { checkIn: '' } }));
  const w = worker.page;
  await w.goto(`/worker/jobs/${b._id}`);
  await expect(w.getByRole('button', { name: t('booking.action.workDone') })).toBeVisible();
  await expect(w.getByTestId('worker-visit')).toHaveCount(0);
  await customer.page.goto(`/bookings/${b._id}`);
  await expect(customer.page.getByRole('heading', { name: startsWith(t('booking.status.accepted')) }).or(customer.page.getByText(t('booking.status.accepted')).first()).first()).toBeVisible();
  await expect(customer.page.getByTestId('customer-visit')).toHaveCount(0);
  await w.getByRole('button', { name: t('booking.action.workDone') }).click();
  await w.getByRole('dialog').getByRole('button', { name: t('booking.action.workDone') }).click();
  await expect(w.getByText(t('booking.done.confirmed'))).toBeVisible();
  await close(worker, customer);
});

for (const [lang, mode] of [['en', 'light'], ['ur', 'dark']]) {
  test(`axe and widths: every new page in ${lang}, ${mode} mode`, async ({ browser }) => {
    test.setTimeout(240_000);
    const tl = T(lang);
    const [worker, customer] = await pair(browser, `Axe M10 ${lang}`, { contact: 'Brother 0300-1234567' });
    const b = await job(customer, worker);
    const problems = [];
    const check = async (page, label) => {
      await page.waitForLoadState('networkidle');
      const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
      problems.push(...violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${label}: ${v.id} ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`));
      for (const width of [360, 768, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        // the header arranges itself one moment after the change of the window (headerFit.js), so the page gets a second
        const tooWide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        const until = Date.now() + 1000;
        while ((await tooWide()) > 0 && Date.now() < until) await page.waitForTimeout(100);
        if ((await tooWide()) > 0) problems.push(`${label} at ${width}px: ${await tooWide()}px too wide`);
      }
      await page.setViewportSize({ width: 1280, height: 800 });
    };
    for (const who of [worker, customer]) {
      await who.page.request.patch('/api/users/me/preferences', { data: { preferredLanguage: lang, preferredTheme: mode } });
      await setMode(who.page, mode);
      await setLanguage(who.page, lang);
    }
    const [w, c] = [worker.page, customer.page];
    const go = (scope) => scope.getByRole('button', { name: tl('cases.step.next'), exact: true }).click();

    await c.goto(`/bookings/${b._id}`);
    await expect(c.getByTestId('arrival-code')).toBeVisible();
    await check(c, 'the customer: the code');
    await w.goto(`/worker/jobs/${b._id}/arrive`);
    await expect(flow(w)).toHaveAttribute('data-step', 'code');
    await check(w, 'the code');
    await flow(w).getByRole('button', { name: tl('visits.flow.noCode') }).click();
    await check(w, 'why no code');
    await pick(flow(w), 'no-code', 'nobody_home');
    await go(flow(w));
    await check(w, 'may we look');
    await pick(flow(w), 'place-ask', 'no');
    await go(flow(w));
    await expect(flow(w)).toHaveAttribute('data-step', 'result');
    await check(w, 'the result');
    await flow(w).getByRole('button', { name: tl('visits.list.title') }).click();
    await check(w, 'the safety list');
    await pick(w.getByTestId('safety-list'), 'safety-power_off', 'not_possible');
    await go(w.getByTestId('safety-list'));
    await expect(w.getByTestId('safety-stop')).toBeVisible();
    await check(w, 'stop');
    await w.goto(`/worker/jobs/${b._id}/tell-admin`);
    await expect(w.getByTestId('report-flow')).toBeVisible();
    await check(w, 'tell the admin');
    await pick(w.getByTestId('report-flow'), 'report-kind', 'threat');
    await go(w.getByTestId('report-flow'));
    await check(w, 'tell the admin: words');
    await w.getByTestId('report-flow').getByRole('button', { name: tl('cases.send') }).click();
    await expect(w.getByTestId('report-sent')).toBeVisible();
    await check(w, 'tell the admin: sent');
    await w.goto(`/worker/jobs/${b._id}`);
    await expect(w.getByTestId('safety-report')).toHaveCount(1);
    await check(w, 'the worker\'s booking page');
    await w.goto('/worker/jobs');
    await expect(w.getByTestId('booking-card').first()).toBeVisible();
    await check(w, 'my jobs');
    await w.goto('/emergency');
    await expect(w.getByTestId('family')).toBeVisible();
    await check(w, 'emergency');
    await c.reload();
    await expect(c.getByTestId('arrival-question')).toBeVisible();
    await check(c, 'the customer: is the worker with you');
    await c.goto('/safety');
    await c.locator('label:has(input[type=radio])').first().click();
    await check(c, 'safety at work');

    const admin = await openAdmin(browser, { lang, mode });
    const a = admin.page;
    try { // every test file shares this account: it goes back to English and light, even when this test fails
      await a.goto('/admin/safety');
      await expect(a.getByTestId('safety-report').first()).toBeVisible();
      await check(a, 'admin: safety reports');
      await a.getByRole('button', { name: tl('visits.admin.close') }).first().click();
      await expect(a.getByRole('dialog')).toBeVisible();
      await check(a, 'admin: answer and close');
      await a.goto(`/admin/bookings?q=${b.code}`);
      await a.getByRole('button', { name: new RegExp(b.code) }).first().click();
      await expect(a.getByTestId('admin-visit')).toBeVisible();
      await check(a, 'admin: the booking');
    } finally {
      await a.request.patch('/api/users/me/preferences', { data: { preferredLanguage: 'en', preferredTheme: 'light' } });
    }
    expect(problems, problems.join('\n')).toEqual([]);
    await close(worker, customer, admin);
  });
}
