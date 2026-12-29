// Module 9: who sees what. Every row of the table for each viewer, and a search for a person's words in every
// answer, notification, audit entry and log line. Synthetic accounts and words.
import { describe, test, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import AuditLog from '../../models/AuditLog.js';
import DisputeCase from '../../models/DisputeCase.js';
import Notification from '../../models/Notification.js';
import { createApp } from '../../app.js';
import { startTestDb, stopTestDb } from '../helpers/testDb.js';
import { completedBooking, makeAdmin, makeCustomer, makeWorker } from '../helpers/module4.js';
import { get, post } from '../helpers/module8.js';
import { adminCase, adminPost, answer, claim, decide, newCase, readCase } from '../helpers/module9.js';

let app;
let admin;
beforeAll(async () => { await startTestDb(); app = createApp(); admin = await makeAdmin(app); }, 120000);
afterAll(stopTestDb);
afterEach(() => vi.restoreAllMocks());

const OPENER = 'Zebra kitchen words'; // the opener's
const OTHER = 'Purple ladder words'; // the other person's
const QUESTION = 'Which evening was it, giraffe?';
const REPLY = 'Turquoise evening words';

// one whole case: both speak, both are asked, both reply, the admin decides
async function whole(kind, card) {
  const [customer, worker] = [await makeCustomer(app, { name: 'Sana Longname (synthetic)' }), await makeWorker(app)];
  const logs = [];
  for (const m of ['log', 'info', 'warn', 'error']) vi.spyOn(console, m).mockImplementation((...a) => logs.push(a.join(' ')));
  const b = await completedBooking(app, customer, worker);
  const c = await newCase(app, customer, b._id, { kind, card, text: OPENER, claims: [claim(card)] });
  await answer(app, worker, c._id, { text: OTHER, claims: [claim('finished')] });
  const ids = {};
  for (const to of ['customer', 'worker']) ids[to] = (await adminPost(app, admin, c._id, 'questions', { to, text: `${QUESTION} ${to}` })).body.case.questions.at(-1)._id;
  await post(app, customer, `/api/cases/${c._id}/questions/${ids.customer}/reply`, { text: `${REPLY} customer` });
  await post(app, worker, `/api/cases/${c._id}/questions/${ids.worker}/reply`, { text: `${REPLY} worker` });
  return { customer, worker, b, c, logs };
}
const everythingFor = async (who, { b, c }) => JSON.stringify(await Promise.all([
  readCase(app, who, c._id), get(app, who, `/api/bookings/${b._id}`), get(app, who, '/api/bookings/mine'), get(app, who, `/api/bookings/${b._id}/record`), get(app, who, '/api/notifications?limit=50'),
].map((p) => p.then((r) => { expect(r.status).toBe(200); return r.body; }))));

describe('a behaviour case', () => {
  test('the other person sees only the kind, the dates and the decision; no word of the opener is in any answer to him, notification, audit entry or log line', async () => {
    const all = await whole('behaviour', 'behaviour');
    const { customer, worker, c, logs } = all;
    const seen = (await readCase(app, worker, c._id)).body.case;
    expect(seen).toMatchObject({ kind: 'behaviour', status: 'open', openedBy: 'customer', statement: null, answer: { text: OTHER }, answered: true });
    const ofWorker = await everythingFor(worker, all);
    for (const words of [OPENER, `${QUESTION} customer`, `${REPLY} customer`]) expect(ofWorker).not.toContain(words);
    for (const words of [OTHER, `${QUESTION} worker`, `${REPLY} worker`]) expect(ofWorker).toContain(words);
    const ofCustomer = await everythingFor(customer, all);
    for (const words of [OTHER, `${QUESTION} worker`, `${REPLY} worker`]) expect(ofCustomer).not.toContain(words);
    expect((await readCase(app, customer, c._id)).body.case).toMatchObject({ statement: { text: OPENER }, answer: null, answered: true });

    await decide(app, admin, c._id, { decision: 'cannot_say', note: 'Please be polite.' });
    for (const who of [customer, worker]) expect((await readCase(app, who, c._id)).body.case.decision).toMatchObject({ result: 'cannot_say', note: 'Please be polite.' });
    expect(await everythingFor(worker, all)).not.toContain(OPENER);
    const stored = JSON.stringify([await Notification.find().lean(), await AuditLog.find().lean()]);
    for (const words of [OPENER, OTHER, QUESTION, REPLY, 'Please be polite', 'Sana']) expect(stored).not.toContain(words);
    for (const words of [OPENER, OTHER, QUESTION, REPLY, 'Please be polite', 'Sana']) expect(logs.join('\n')).not.toContain(words);
  });
  test('"This is right" is not offered: he does not see what he would agree with', async () => {
    const [customer, worker] = [await makeCustomer(app), await makeWorker(app)];
    const b = await completedBooking(app, customer, worker);
    const c = await newCase(app, worker, b._id, { kind: 'behaviour', card: 'behaviour', text: OPENER, claims: [claim('behaviour')] });
    const res = await answer(app, customer, c._id, { stance: 'agree' });
    expect([res.status, res.body.code]).toEqual([400, 'CASE_STANCE_INVALID']);
    expect((await answer(app, customer, c._id, { text: OTHER })).status).toBe(200);
  });
});

describe('every other kind', () => {
  test('both read both statements; questions and replies only one\'s own; comparison, first claims and earlier decisions only the admin', async () => {
    const all = await whole('quality', 'bad_quality');
    const { customer, worker, c } = all;
    for (const [who, other] of [[customer, 'worker'], [worker, 'customer']]) {
      const { body } = await readCase(app, who, c._id);
      expect(body.case).toMatchObject({ statement: { text: OPENER, claims: [claim('bad_quality')] }, answer: { text: OTHER } });
      const text = JSON.stringify(body);
      expect(text).not.toContain(`${QUESTION} ${other}`);
      expect(text).not.toContain(`${REPLY} ${other}`);
      expect(Object.keys(body)).toEqual(['case']);
      for (const key of ['found', 'corrected', 'countedAgainst', 'sheet', 'earlier', 'version', 'source', 'fileId', 'sha256', 'askedBy']) expect(text).not.toContain(`"${key}"`);
    }
    expect((await readCase(app, worker, c._id)).body.case.otherName).toBe('Sana L.'); // the worker sees a customer's short name, as on the booking
    const { body } = await adminCase(app, admin, c._id);
    expect(body.case.questions).toHaveLength(2);
    expect(body.case.statement).toMatchObject({ text: OPENER, found: [expect.objectContaining({ kind: 'bad_quality' })] });
    expect(Object.keys(body).sort()).toEqual(['case', 'caseRecord', 'earlier', 'record', 'sheet']);
    expect(JSON.stringify(body)).not.toMatch(/\b0?3\d{9}\b|@example/); // no phone number and no email, also not for the admin here
    expect((await readCase(app, admin, c._id)).body.case.statement.text).toBe(OPENER);
  });
  test('somebody else gets 404 for every address of a case, and the words are in no log entry', async () => {
    const { c } = await whole('damage', 'damage');
    const other = await makeCustomer(app);
    const q = (await DisputeCase.findById(c._id).lean()).questions[0]._id;
    for (const run of [() => readCase(app, other, c._id), () => post(app, other, `/api/cases/${c._id}/withdraw`, {}), () => answer(app, other, c._id, { text: 'x' }), () => post(app, other, `/api/cases/${c._id}/questions/${q}/reply`, { text: 'x' }), () => get(app, other, `/api/cases/${c._id}/recordings/${q}/file`)]) {
      const res = await run();
      expect([res.status, res.body.code]).toEqual([404, 'CASE_NOT_FOUND']);
    }
    const text = JSON.stringify(await AuditLog.find({ targetType: 'DisputeCase' }).lean());
    for (const words of [OPENER, OTHER, QUESTION, REPLY]) expect(text).not.toContain(words);
  });
});
