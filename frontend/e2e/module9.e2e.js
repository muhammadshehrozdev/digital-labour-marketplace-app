// Module 9 end to end: "Report a problem", the answer, the admin's case page.
//   1. bad work: the customer types, adds and takes out a sentence; the worker answers; the admin asks, gets a reply and decides
//   2. a payment marked as not right -> a case -> "received": balance and earnings change, the work record still says nothing was changed
//   3. a worker who was never paid -> "still owed"
//   4. behaviour: the other person sees only the kind, also in the answers of the server
//   5. an own voice recording (Chromium's test microphone): the speaker and the admin hear it, the other person cannot
//   6. "This work was not done" (an old kind): the other person answers, the admin decides on the case page
//   7. "Did you also say this?": Yes puts the sentence into the case and the admin sees that the website had asked; No adds nothing
//   8. axe (WCAG 2.2 AA) and "no sideways scrolling" at 360, 768 and 1280 px, in English and Urdu, light and dark
// Synthetic accounts, the e2e database only. Every sentence and amount is synthetic test data.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import config from '../playwright.config.js';
import { T, arrive, login, readyWorker, registerUser, setLanguage, setMode, skipTour, startsWith, uniqueEmail, watchConsole } from './helpers.js';
import { E2E_ADMIN } from './accounts.js';

// a test microphone that makes a sound of its own; no real device is opened
const { launchOptions } = config.use;
test.use({ actionTimeout: 15_000, launchOptions: { ...launchOptions, args: [...launchOptions.args, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

const t = T('en');
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const phone = () => `0300${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
const pktDay = (offset = 0) => new Date(Date.now() + 5 * 3600e3 + offset * 864e5).toISOString().slice(0, 10);
const say = (kind, amount = null) => ({ kind, amount });

async function newWorker(browser, name) {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await setLanguage(page, 'en');
  const made = await readyWorker(page, { name, bio: `Synthetic e2e worker m9 ${Date.now()}` });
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
  return { context, page, ...(await registerUser(page, { role: 'customer', name, email: uniqueEmail('e2e.m9.customer'), phone: phone() })) };
}
const pair = async (browser, what) => [await newWorker(browser, `E2E ${what} Worker ${Date.now()} (synthetic)`), await newCustomer(browser, `E2E ${what} Customer (synthetic)`)];
async function openAdmin(browser, { lang = 'en', mode = 'light' } = {}) {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await setLanguage(page, lang);
  await setMode(page, mode);
  await login(page, E2E_ADMIN.email, E2E_ADMIN.password, lang);
  // every test file shares this account: the language and colours that an earlier file saved there would win over the ones of this browser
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

// An agreed job of Rs 2,500; `done`: both pressed "Work done".
async function job(customer, worker, { done = true } = {}) {
  const { booking: b } = await call(customer, '/api/bookings', {
    workerIdCode: worker.code, skillId: 'elec_wiring', preferredDate: pktDay(0), timeSlot: 'any', city: 'Islamabad', area: 'G-9 Markaz', description: 'E2E synthetic job.', offer: { amount: 2500, unit: 'job', duration: 'few_hours' },
  });
  await post(worker, `${b._id}/accept`);
  await post(worker, `${b._id}/terms/agree`, { version: 1 });
  if (done) await arrive(worker, b._id);
  if (done) for (const who of [worker, customer]) await post(who, `${b._id}/confirm-done`);
  return b;
}
const openCase = async (who, id, body) => (await call(who, `/api/bookings/${id}/cases`, body)).case;
const answerCase = async (who, id, body) => (await call(who, `/api/cases/${id}/answer`, body)).case;

// --- the website's own steps ---
const flow = (page) => page.getByTestId('case-flow');
const pick = (scope, name, value) => scope.locator(`label:has(input[name=${name}][value=${value}])`).click();
const next = (page) => flow(page).getByRole('button', { name: t('cases.step.next') }).click();
// "Send", then from the "Sent" page to the case; gives the id of the case
async function sendIt(page, tl = t) {
  await flow(page).getByRole('button', { name: tl('cases.send') }).click();
  await expect(page.getByText(tl('cases.next.sent'))).toBeVisible();
  await page.getByRole('link', { name: tl('cases.next.open') }).click();
  await expect(page).toHaveURL(/\/cases\/[a-f0-9]{24}$/);
  return page.url().split('/').pop();
}
const atStep = (page, name) => expect(flow(page)).toHaveAttribute('data-step', name);
async function decide(admin, value, note, { amount } = {}) {
  const panel = admin.page.getByRole('region', { name: t('cases.admin.decide.title'), exact: true });
  await pick(panel, 'case-decision', value);
  if (amount) await panel.getByRole('textbox', { name: t('cases.admin.decide.amount') }).fill(amount);
  await panel.getByRole('textbox', { name: t('cases.admin.decide.note') }).fill(note);
  await panel.getByRole('button', { name: t('cases.admin.decide.save') }).click();
  await expect(admin.page.getByTestId('case-decision')).toContainText(note);
}

test('bad work: own words, a sentence added and one taken out, the answer, a question of the admin, the decision', async ({ browser }) => {
  test.setTimeout(180_000);
  const [worker, customer] = await pair(browser, 'Quality');
  const b = await job(customer, worker);
  const [c, w] = [customer.page, worker.page];
  const watches = [watchConsole(c), watchConsole(w)];

  await c.goto(`/bookings/${b._id}`);
  await c.getByRole('link', { name: t('cases.report') }).click();
  await atStep(c, 'about');
  await pick(flow(c), 'case-kind', 'quality');
  await next(c);
  await atStep(c, 'what');
  await pick(flow(c), 'case-card', 'bad_quality');
  await next(c);
  await atStep(c, 'words');
  await flow(c).getByRole('textbox').fill('The new switch is loose and gets hot.');
  await next(c);
  await atStep(c, 'understood');
  await expect(flow(c).getByTestId('claims')).toContainText(t('cases.claim.bad_quality'));
  await flow(c).getByRole('button', { name: t('cases.add'), exact: true }).click();
  const add = c.getByRole('dialog', { name: t('cases.add') });
  await pick(add, 'claim-kind', 'wrong_time');
  await add.getByRole('button', { name: t('cases.addThis') }).click();
  await expect(flow(c).getByTestId('claims')).toContainText(t('cases.claim.wrong_time'));
  await flow(c).getByRole('listitem').filter({ hasText: t('cases.claim.wrong_time') }).getByRole('button', { name: startsWith(t('cases.notSaid')) }).click(); // not said after all
  await expect(flow(c).getByTestId('claims')).not.toContainText(t('cases.claim.wrong_time'));
  await next(c);
  await atStep(c, 'send');
  const id = await sendIt(c);
  await expect(c.getByText(t('cases.page.noAnswer'))).toBeVisible();

  // the worker finds it on the booking, reads the words and tells their side
  await w.goto(`/worker/jobs/${b._id}`);
  await w.getByRole('link', { name: startsWith(t('cases.card.answer')) }).click();
  await expect(w.getByText('The new switch is loose and gets hot.')).toBeVisible();
  await w.getByRole('button', { name: t('cases.answer.title') }).click();
  await atStep(w, 'stance');
  await pick(flow(w), 'case-stance', 'disagree');
  await next(w);
  await pick(flow(w), 'case-card', 'finished');
  await next(w);
  await flow(w).getByRole('textbox').fill('I finished the work and tested it.');
  await next(w);
  await expect(flow(w).getByTestId('claims')).toContainText(t('cases.claim.finished'));
  await next(w);
  await flow(w).getByRole('button', { name: t('cases.send') }).click();
  await expect(w.getByRole('region', { name: t('cases.page.youSaid') })).toContainText('I finished the work and tested it.');

  // the admin: from the list to the case, a ready question to the customer
  const admin = await openAdmin(browser);
  const a = admin.page;
  await a.goto('/admin/cases');
  const { code } = (await (await a.request.get(`/api/admin/cases/${id}`)).json()).case;
  await a.getByRole('button', { name: t('cases.admin.openCase', { code }) }).click();
  await expect(a).toHaveURL(`/admin/cases/${id}`);
  await expect(a.getByText(t('cases.admin.record.ok'))).toBeVisible();
  await expect(a.getByRole('table', { name: t('cases.admin.table.title') })).toContainText(t('cases.admin.result.same')); // "Work done" was pressed by the customer
  await a.getByRole('button', { name: t('cases.admin.questions.own') }).click();
  const ask = a.getByRole('dialog', { name: t('cases.admin.questions.own') });
  await pick(ask, 'ask-to', 'customer');
  await ask.getByRole('combobox', { name: t('cases.admin.questions.which') }).selectOption('what_is_wrong');
  await ask.getByRole('button', { name: t('cases.admin.questions.send') }).click();
  await expect(ask).toHaveCount(0);

  await c.reload();
  const question = c.getByRole('listitem').filter({ hasText: t('cases.ask.what_is_wrong') });
  await question.getByRole('textbox', { name: t('cases.page.yourReply') }).fill('It moves when I press it.');
  await question.getByRole('button', { name: t('cases.page.reply') }).click();
  await expect(question).toContainText('It moves when I press it.');
  await w.reload();
  await expect(w.getByText('It moves when I press it.')).toHaveCount(0); // a reply is only for the admin

  await a.reload();
  await expect(a.getByText('It moves when I press it.')).toBeVisible();
  await decide(admin, 'partly_right', 'The switch must be fixed. The rest was done.');
  for (const page of [c, w]) {
    await page.reload();
    await expect(page.getByTestId('case-decision')).toContainText('The switch must be fixed. The rest was done.');
  }
  watches.forEach((x) => x.assertClean());
  await close(worker, customer, admin);
});

test('a payment marked as not right: "the money was received" changes balance and earnings, not the work record', async ({ browser }) => {
  test.setTimeout(180_000);
  const [worker, customer] = await pair(browser, 'Payment');
  const b = await job(customer, worker);
  const paid = await post(customer, `${b._id}/payments`, { kind: 'final', amount: 2500, method: 'cash', paidOn: pktDay(0) });
  const paymentId = paid.payments[0]._id;
  await post(worker, `${b._id}/payments/${paymentId}/dispute`, { reason: 'not_received' });
  const earned = async () => JSON.stringify(await (await worker.page.request.get('/api/workers/me/earnings')).json());
  expect(await earned()).not.toContain('"confirmed":2500');

  const c = customer.page;
  await c.goto(`/bookings/${b._id}`);
  await c.getByTestId('payments-card').getByRole('link', { name: t('cases.askAdmin') }).click();
  await atStep(c, 'what'); // the kind is known already
  await pick(flow(c), 'case-card', 'paid');
  await next(c);
  await next(c); // no words: a person who cannot write can still send
  await expect(flow(c).getByTestId('claims')).toContainText(t('cases.claim.paid'));
  await next(c);
  const id = await sendIt(c);
  await answerCase(worker, id, { stance: 'disagree', card: 'not_paid', text: '', claims: [say('not_paid')] });

  const admin = await openAdmin(browser);
  await admin.page.goto(`/admin/cases/${id}`);
  await decide(admin, 'received', 'The customer showed the paper with the date.');
  await c.goto(`/bookings/${b._id}`);
  await expect(c.getByTestId('payment-summary')).not.toContainText(t('wage.state.not_paid'));
  await expect(c.getByTestId('payment-records')).toContainText(t('cases.decision.received'));
  const { booking } = await (await c.request.get(`/api/bookings/${b._id}`)).json();
  expect(booking.paymentSummary).toMatchObject({ state: 'paid', confirmedPaid: 2500, balance: 0 });
  expect(booking.payments[0].status).toBe('disputed'); // the record itself never changes
  const summary = await (await worker.page.request.get('/api/workers/me/earnings')).json();
  expect(JSON.stringify(summary)).toMatch(/2500/);
  await c.goto(`/bookings/${b._id}/record`);
  await expect(c.getByTestId('record-check')).toHaveAttribute('data-state', 'sealed');
  await close(worker, customer, admin);
});

test('a worker who was never paid: "the money is still owed" with the amount', async ({ browser }) => {
  test.setTimeout(150_000);
  const [worker, customer] = await pair(browser, 'Unpaid');
  const b = await job(customer, worker);
  const w = worker.page;
  await w.goto(`/worker/jobs/${b._id}/problem`);
  await pick(flow(w), 'case-kind', 'payment');
  await next(w);
  await pick(flow(w), 'case-card', 'not_paid');
  await next(w);
  await flow(w).getByRole('textbox').fill('Mujhe paise nahi mile');
  await next(w);
  await flow(w).getByRole('button', { name: startsWith(t('cases.addAmount')) }).click();
  const dialog = w.getByRole('dialog', { name: t('cases.addAmount') });
  await dialog.getByRole('textbox', { name: t('cases.amount') }).fill('2500');
  await dialog.getByRole('button', { name: t('cases.saveAmount') }).click();
  await expect(flow(w).getByTestId('claims')).toContainText('2,500');
  await next(w);
  const id = await sendIt(w);
  await answerCase(customer, id, { stance: 'agree', card: null, text: '', claims: [] });
  const admin = await openAdmin(browser);
  await admin.page.goto(`/admin/cases/${id}`);
  await decide(admin, 'still_owed', 'Both say that nothing was paid yet.', { amount: '2500' });
  for (const [who, url] of [[worker, `/worker/jobs/${b._id}/cases/${id}`], [customer, `/bookings/${b._id}/cases/${id}`]]) {
    await who.page.goto(url);
    await expect(who.page.getByTestId('case-decision')).toContainText('2,500');
    await expect(who.page.getByTestId('case-decision')).toContainText(t('cases.noMoney'));
  }
  await close(worker, customer, admin);
});

test('behaviour: the other person learns only that there is a report, also from the server', async ({ browser }) => {
  test.setTimeout(150_000);
  const [worker, customer] = await pair(browser, 'Behaviour');
  const b = await job(customer, worker);
  const SECRET = 'He shouted at my mother in the kitchen';
  const made = await openCase(customer, b._id, { kind: 'behaviour', card: 'behaviour', text: SECRET, claims: [say('behaviour')] });
  const w = worker.page;
  const answers = [];
  w.on('response', async (r) => { if (r.url().includes('/api/')) answers.push(await r.text().catch(() => '')); });
  await w.goto(`/worker/jobs/${b._id}`);
  await w.getByRole('link', { name: startsWith(t('cases.card.answer')) }).click();
  await expect(w.getByText(t('cases.answer.behaviour'))).toBeVisible();
  await w.getByRole('button', { name: t('cases.answer.title') }).click();
  await atStep(w, 'words'); // no question that gives something away
  await flow(w).getByRole('textbox').fill('I spoke loudly because of the machine.');
  await w.goto('/notifications').catch(() => {});
  await w.waitForLoadState('networkidle');
  expect(answers.length).toBeGreaterThan(3);
  expect(answers.join('\n')).not.toMatch(/shouted|my mother/);
  await expect(w.getByText(SECRET)).toHaveCount(0);
  await answerCase(worker, made._id, { stance: null, card: null, text: 'I spoke loudly because of the machine.', claims: [] });
  await customer.page.goto(`/bookings/${b._id}/cases/${made._id}`);
  await expect(customer.page.getByText(t('cases.page.answeredHidden'))).toBeVisible();
  await expect(customer.page.getByText('I spoke loudly because of the machine.')).toHaveCount(0);
  const admin = await openAdmin(browser);
  await admin.page.goto(`/admin/cases/${made._id}`);
  await expect(admin.page.getByText(SECRET)).toBeVisible();
  await expect(admin.page.getByText('I spoke loudly because of the machine.')).toBeVisible();
  await close(worker, customer, admin);
});

test('an own voice recording: the speaker and the admin hear it, the other person cannot', async ({ browser }) => {
  test.setTimeout(150_000);
  const [worker, customer] = await pair(browser, 'Voice');
  const b = await job(customer, worker);
  const made = await openCase(customer, b._id, { kind: 'damage', card: 'damage', text: '', claims: [say('damage')] });
  const c = customer.page;
  await c.goto(`/bookings/${b._id}/cases/${made._id}`);
  const box = c.getByRole('group', { name: t('cases.voice.title') });
  await expect(box).toContainText(t('cases.voice.who'));
  await box.getByRole('button', { name: t('cases.voice.start') }).click();
  await expect(box).toContainText(t('cases.voice.running', { seconds: 2, max: 60 }));
  await box.getByRole('button', { name: t('cases.voice.stop') }).click();
  await expect(box.getByRole('button', { name: t('cases.voice.listen') })).toBeVisible();
  await box.getByRole('button', { name: t('cases.voice.send') }).click();
  await expect(c.getByRole('button', { name: t('cases.voice.delete') })).toBeVisible();

  const { case: mine } = await (await c.request.get(`/api/cases/${made._id}`)).json();
  const file = `/api/cases/${made._id}/recordings/${mine.statement.recording._id}/file`;
  const own = await c.request.get(file);
  expect([own.status(), own.headers()['content-type'].split(';')[0], own.headers()['cache-control']]).toEqual([200, 'audio/webm', expect.stringContaining('no-store')]);
  await worker.page.goto(`/worker/jobs/${b._id}/cases/${made._id}`);
  await expect(worker.page.getByRole('heading', { name: t('cases.page.otherSaid') })).toBeVisible();
  await expect(worker.page.getByRole('button', { name: t('cases.voice.listen') })).toHaveCount(0);
  expect((await worker.page.request.get(file)).status()).toBe(404);

  const admin = await openAdmin(browser);
  const heard = [];
  admin.page.on('response', (r) => { if (r.url().endsWith('/file')) heard.push(r.status()); });
  await admin.page.goto(`/admin/cases/${made._id}`);
  await expect(admin.page.getByText(t('cases.admin.recording.logged'))).toBeVisible();
  await admin.page.waitForLoadState('networkidle');
  expect(heard).toEqual([]); // nothing is loaded before the press: every listening is written down
  await admin.page.getByRole('button', { name: t('cases.admin.recording.listen') }).click();
  await expect.poll(() => heard.length).toBeGreaterThan(0);
  expect(heard.every((s) => [200, 206].includes(s))).toBe(true);
  await close(worker, customer, admin);
});

test('a person who does not write answers a report about behaviour with the voice alone; the admin hears it', async ({ browser }) => {
  test.setTimeout(150_000);
  const [worker, customer] = await pair(browser, 'Voice alone');
  const b = await job(customer, worker);
  const made = await openCase(customer, b._id, { kind: 'behaviour', card: 'behaviour', text: '', claims: [say('behaviour')] });
  const w = worker.page;
  await w.goto(`/worker/jobs/${b._id}/cases/${made._id}`);
  await w.getByRole('button', { name: t('cases.answer.title') }).click();
  await atStep(w, 'words');
  await w.getByRole('button', { name: t('cases.voice.instead') }).click();
  const box = w.getByRole('group', { name: t('cases.voice.title') });
  await box.getByRole('button', { name: t('cases.voice.start') }).click();
  await expect(box).toContainText(t('cases.voice.running', { seconds: 1, max: 60 }));
  await box.getByRole('button', { name: t('cases.voice.stop') }).click();
  await box.getByRole('button', { name: t('cases.voice.send') }).click();
  await expect(w.getByText(t('cases.page.byVoice'))).toBeVisible();
  await expect(w.getByRole('button', { name: t('cases.voice.delete') })).toBeVisible();

  await customer.page.goto(`/bookings/${b._id}/cases/${made._id}`);
  await expect(customer.page.getByText(t('cases.page.answeredHidden'))).toBeVisible();
  const admin = await openAdmin(browser);
  await admin.page.goto(`/admin/cases/${made._id}`);
  await expect(admin.page.getByText(t('cases.admin.words.voiceOnly'))).toBeVisible();
  await expect(admin.page.getByRole('button', { name: t('cases.admin.recording.listen') })).toBeVisible();
  await close(worker, customer, admin);
});

test('"This work was not done" (an old kind): the worker answers, the admin decides on the case page', async ({ browser }) => {
  test.setTimeout(150_000);
  const [worker, customer] = await pair(browser, 'Contested');
  const b = await job(customer, worker, { done: false });
  await arrive(worker, b._id);
  await post(worker, `${b._id}/confirm-done`);
  await post(customer, `${b._id}/contest-done`, { reasonCode: 'work_not_done', note: 'Only one light works.' });
  const w = worker.page;
  await w.goto(`/worker/jobs/${b._id}`);
  await w.getByRole('link', { name: startsWith(t('cases.card.answer')) }).click();
  await expect(w.getByText('Only one light works.')).toBeVisible();
  const id = w.url().split('/').pop();
  await answerCase(worker, id, { stance: 'disagree', card: 'finished', text: 'All lights work, I tested them.', claims: [say('finished')] });
  const admin = await openAdmin(browser);
  await admin.page.goto(`/admin/cases/${id}`);
  await expect(admin.page.getByText('All lights work, I tested them.')).toBeVisible();
  await decide(admin, 'work_done', 'The photos show that the lights work.');
  await customer.page.goto(`/bookings/${b._id}/cases/${id}`);
  await expect(customer.page.getByTestId('case-decision')).toContainText('The photos show that the lights work.');
  expect((await (await customer.page.request.get(`/api/bookings/${b._id}`)).json()).booking.status).toBe('completed');
  await close(worker, customer, admin);
});

// Sentences of our own for which the trained model asks (it is frozen, so the questions stay the same).
test('"Did you also say this?": Yes puts the sentence into the case and the admin sees that the website had asked; No adds nothing', async ({ browser }) => {
  test.setTimeout(180_000);
  const [worker, customer] = await pair(browser, 'Also');
  const [one, two] = [await job(customer, worker), await job(customer, worker)];
  const c = customer.page;
  const watch = watchConsole(c);
  const report = async (b, words) => {
    await c.goto(`/bookings/${b._id}/problem`);
    await pick(flow(c), 'case-kind', 'quality');
    await next(c);
    await pick(flow(c), 'case-card', 'bad_quality');
    await next(c);
    await flow(c).getByRole('textbox').fill(words);
    await next(c);
    await atStep(c, 'also:0');
    await expect(flow(c).getByRole('heading', { name: t('cases.also.title') })).toBeVisible();
  };
  const paid = t('cases.claim.paid_amount', { amount: 'Rs 2,000' });

  await report(one, 'Switch dheela hai aur 2000 meri jaib se gaye');
  await expect(flow(c).getByTestId('also')).toContainText(paid);
  await expect(flow(c).getByRole('radio', { checked: true })).toHaveCount(0); // nothing is chosen in advance
  await next(c);
  await expect(flow(c).getByText(t('cases.step.choose'))).toBeVisible();
  await pick(flow(c), 'case-also-0', 'yes');
  await next(c);
  await atStep(c, 'understood');
  await expect(flow(c).getByTestId('claims')).toContainText(paid);
  await next(c);
  const first = await sendIt(c);
  await expect(c.getByText(paid)).toBeVisible();

  await report(two, 'The switch is loose and two lights are still hanging');
  await expect(flow(c).getByTestId('also')).toContainText(t('cases.claim.not_finished'));
  await pick(flow(c), 'case-also-0', 'no');
  await next(c);
  await atStep(c, 'understood');
  await expect(flow(c).getByTestId('claims').getByRole('listitem')).toHaveCount(1);
  await next(c);
  const second = await sendIt(c);
  await expect(c.getByText(t('cases.claim.not_finished'))).toHaveCount(0);

  const admin = await openAdmin(browser);
  const table = admin.page.getByRole('table', { name: t('cases.admin.table.title') });
  await admin.page.goto(`/admin/cases/${first}`);
  await expect(table.getByText(t('cases.admin.table.asked'))).toHaveCount(1);
  await admin.page.goto(`/admin/cases/${second}`);
  await expect(table).toBeVisible();
  await expect(admin.page.getByText(t('cases.admin.table.asked'))).toHaveCount(0);
  await expect(admin.page.getByText(t('cases.claim.not_finished'))).toHaveCount(0); // a No is shown to nobody
  for (const [who, id] of [[customer, second], [worker, second], [admin, second]]) {
    const url = who === admin ? `/api/admin/cases/${id}` : `/api/cases/${id}`;
    expect(await (await who.page.request.get(url)).text()).not.toMatch(/"asked"|"also"/);
  }
  watch.assertClean();
  await close(worker, customer, admin);
});

// The Help centre shows the steps of the three guides, also the new one.
test('the Help centre shows the steps of "Report a problem", with the question of the website', async ({ page }) => {
  await setLanguage(page, 'en');
  await page.goto('/help');
  const steps = t('cases.guides.reportProblem.steps').split('|');
  for (const step of steps) await expect(page.getByText(step, { exact: true })).toHaveCount(1);
});

for (const lang of ['en', 'ur']) for (const mode of ['light', 'dark']) {
  test(`axe and widths: the report, the case page and the admin's pages in ${lang}, ${mode} mode`, async ({ browser }) => {
    test.setTimeout(240_000);
    const tl = T(lang);
    const [worker, customer] = await pair(browser, `Axe M9 ${lang} ${mode}`);
    const b = await job(customer, worker);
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
    const go = () => flow(p).getByRole('button', { name: tl('cases.step.next') }).click();
    await p.goto(`/bookings/${b._id}/problem`);
    await atStep(p, 'about');
    await check(p, 'what is it about');
    await pick(flow(p), 'case-kind', 'overcharge');
    await go();
    await check(p, 'cards');
    await pick(flow(p), 'case-card', 'asked_more');
    await go();
    await check(p, 'own words');
    await flow(p).getByRole('textbox').fill('مستری نے 3000 مانگے');
    await go();
    await atStep(p, 'also:0'); // After these words the website asks "Did you also say this?"
    await check(p, 'did you also say this');
    await pick(flow(p), 'case-also-0', 'no');
    await go();
    await atStep(p, 'understood');
    await check(p, 'did we understand you');
    await flow(p).getByRole('button', { name: tl('cases.add'), exact: true }).click();
    await expect(p.getByRole('dialog')).toBeVisible();
    await check(p, 'add something');
    await p.getByRole('dialog').getByRole('button', { name: tl('common.cancel'), exact: true }).click();
    await go();
    const id = await sendIt(p, tl);
    await answerCase(worker, id, { stance: 'disagree', card: 'price', text: 'We agreed 2500.', claims: [say('price', 2500), say('extra_cost', 500)] });

    const admin = await openAdmin(browser, { lang, mode });
    try { // the shared e2e admin goes back to English and light, even when this test fails
      await admin.page.request.patch('/api/users/me/preferences', { data: { preferredLanguage: lang, preferredTheme: mode } });
      await call(admin, `/api/admin/cases/${id}/questions`, { to: 'customer', code: 'how_much' });
      await admin.page.goto('/admin/cases');
      await expect(admin.page.getByRole('table')).toBeVisible();
      await check(admin.page, 'admin list');
      await admin.page.goto(`/admin/cases/${id}`);
      await expect(admin.page.getByRole('region', { name: tl('cases.admin.decide.title'), exact: true })).toBeVisible();
      await check(admin.page, 'admin case');
      await admin.page.getByRole('button', { name: tl('cases.admin.correct.open', { who: tl('cases.admin.who.worker') }) }).click();
      await check(admin.page, 'admin correction');
    } finally {
      await admin.page.request.patch('/api/users/me/preferences', { data: { preferredLanguage: 'en', preferredTheme: 'light' } });
    }
    await p.reload();
    await expect(p.getByText(tl('cases.ask.how_much'), { exact: true })).toBeVisible();
    await check(p, 'case with a question');
    await p.goto(`/bookings/${b._id}`);
    await check(p, 'booking');
    expect(problems).toEqual([]);
    await close(worker, customer, admin);
  });
}
