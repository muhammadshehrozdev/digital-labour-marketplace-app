// Module 9: "Did you also say this?" over HTTP, with a small model made by hand (not the trained one). Synthetic accounts and words.
import { describe, test, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import AuditLog from '../../models/AuditLog.js';
import Booking from '../../models/Booking.js';
import CaseEntry from '../../models/CaseEntry.js';
import DisputeCase from '../../models/DisputeCase.js';
import Notification from '../../models/Notification.js';
import { createApp } from '../../app.js';
import { startTestDb, stopTestDb } from '../helpers/testDb.js';
import { acceptedBooking, act, completedBooking, makeAdmin, makeCustomer, makeWorker } from '../helpers/module4.js';
import { get, post } from '../helpers/module8.js';
import { adminCase, adminPatch, answer, claim, decide, newCase, openCase, readCase, versionOf } from '../helpers/module9.js';
import { handMade } from '../helpers/readerModel.js';

const live = vi.hoisted(() => ({ model: null, on: true }));
vi.mock('../../config/secondReader.js', async (original) => {
  const real = await original();
  return { get SECOND_READER() { return { ...real.SECOND_READER, ON: live.on }; }, get SECOND_READER_MODEL() { return live.model; } };
});
// zumbo zumbo says "damage", karmo "extra_cost", pelti "behaviour": words of no language, so that no word list knows them
const MODEL = handMade({ damage: { 'w:zumbo': 9 }, extra_cost: { 'w:karmo': 9 }, behaviour: { 'w:pelti': 9 }, came: { 'w:nilo': 0, 'w:tarbo': 0 } });
const TEXT = 'zumbo nilo tarbo';
const MONEY = 'karmo nilo tarbo Rs 700';

let app;
let admin;
let worker;
let customer;
beforeAll(async () => {
  await startTestDb();
  app = createApp();
  [admin, worker, customer] = [await makeAdmin(app), await makeWorker(app), await makeCustomer(app)];
}, 120000);
afterAll(stopTestDb);
beforeEach(async () => { Object.assign(live, { model: MODEL, on: true }); for (const M of [AuditLog, Booking, CaseEntry, DisputeCase, Notification]) await M.collection.deleteMany({}); });
afterEach(() => vi.restoreAllMocks());

const completed = () => completedBooking(app, customer, worker);
const ask = async (b, body, who = customer) => (await post(app, who, '/api/cases/understand', { bookingId: b._id, kind: 'quality', card: 'bad_quality', text: TEXT, ...body })).body;
const stored = async (id, part = 'statement') => (await DisputeCase.findById(id).lean())[part];
const plain = (list) => list.map(({ kind, amount, who, words, source }) => ({ kind, amount, who, words, source }));
const damage = { kind: 'damage', amount: null, who: null, words: ['zumbo'] };
const send = async (more, b) => newCase(app, customer, (b ?? await completed())._id, { text: TEXT, claims: [claim('bad_quality')], ...more });

describe('what was understood', () => {
  test('a question next to the claims; the claims are as before; nothing is stored', async () => {
    const b = await completed();
    const body = await ask(b);
    expect(body).toEqual({ claims: [{ kind: 'bad_quality', amount: null, who: null, words: [], source: 'card' }], also: [damage] });
    expect(await DisputeCase.countDocuments()).toBe(0);
    live.on = false;
    expect(await ask(b)).toEqual({ claims: body.claims });
  });
  test('no question: the answer has no field for it', async () => expect(Object.keys(await ask(await completed(), { text: 'nilo tarbo' }))).toEqual(['claims']));
  test('a question about bad behaviour is never asked', async () => expect(await ask(await completed(), { text: 'pelti pelti nilo tarbo' })).not.toHaveProperty('also'));
});

describe('sending', () => {
  test('Yes: the claim has the source "model" and its words; the admin sees that, the two people do not', async () => {
    const c = await send({ claims: [claim('bad_quality'), claim('damage')], also: [{ kind: 'damage', yes: true }] });
    expect(plain((await stored(c._id)).claims)).toEqual([{ kind: 'bad_quality', amount: null, who: null, words: [], source: 'card' }, { ...damage, source: 'model' }]);
    expect(plain((await stored(c._id)).asked)).toEqual([{ ...damage, source: 'model' }]);
    expect(plain((await stored(c._id)).found).map((x) => x.kind)).toEqual(['bad_quality']); // what the rules found stays that
    const seen = (await adminCase(app, admin, c._id)).body;
    expect(seen.sheet.claims.map((x) => [x.kind, x.source])).toEqual([['bad_quality', 'card'], ['damage', 'model']]);
    for (const who of [customer, worker]) expect(JSON.stringify((await readCase(app, who, c._id)).body)).not.toMatch(/model|asked|"also"|zumbo"\]/);
  });
  test('Yes, and then another amount: by hand, with the marked words; the question is kept as it was asked', async () => {
    const b = await completed();
    expect((await ask(b, { text: MONEY })).also).toEqual([{ kind: 'extra_cost', amount: 700, who: null, words: ['karmo'] }]);
    const c = await send({ text: MONEY, claims: [claim('extra_cost', 750)], also: [{ kind: 'extra_cost', yes: true }] }, b);
    expect(plain((await stored(c._id)).claims)).toEqual([{ kind: 'extra_cost', amount: 750, who: null, words: ['karmo'], source: 'person' }]);
    expect((await stored(c._id)).asked[0]).toMatchObject({ kind: 'extra_cost', amount: 700, source: 'model' });
  });
  test('No: it is not in the case, only in the list for the measurement, and nobody ever gets it', async () => {
    const logs = [];
    for (const m of ['log', 'info', 'warn', 'error']) vi.spyOn(console, m).mockImplementation((...a) => logs.push(a.join(' ')));
    const b = await completed();
    const c = await send({ also: [{ kind: 'damage', yes: false }] }, b);
    expect(c.statement.claims).toEqual([claim('bad_quality')]);
    expect((await stored(c._id)).asked.map((x) => x.kind)).toEqual(['damage']);
    await answer(app, worker, c._id, { text: TEXT, also: [{ kind: 'damage', yes: false }] });
    const words = /damage|"asked"|"also"/;
    const answers = [];
    for (const who of [customer, worker]) for (const path of [`/api/cases/${c._id}`, `/api/bookings/${b._id}`, '/api/bookings/mine', `/api/bookings/${b._id}/record`, '/api/notifications?limit=50']) answers.push(await get(app, who, path));
    for (const path of [`/api/admin/cases/${c._id}`, '/api/admin/cases', `/api/admin/bookings/${b._id}`]) answers.push(await get(app, admin, path));
    await decide(app, admin, c._id, { decision: 'right' });
    for (const who of [customer, worker]) answers.push(await readCase(app, who, c._id));
    for (const res of answers) {
      expect(res.status).toBe(200);
      const { caseActions: _open, ...booking } = res.body.booking ?? {}; // eslint-disable-line no-unused-vars
      const { decisions: _list, ...of } = res.body.case ?? {}; // eslint-disable-line no-unused-vars
      expect(JSON.stringify([{ ...res.body, booking: null, case: null }, booking, of])).not.toMatch(words);
    }
    expect(JSON.stringify([await Notification.find().lean(), await AuditLog.find().lean(), await CaseEntry.find().lean()])).not.toMatch(words);
    expect(logs.join('\n')).not.toMatch(/damage|zumbo/);
  });
  test('No, and then added by hand: by hand. A claim that was not asked: by hand', async () => {
    const no = await send({ claims: [claim('damage'), claim('not_finished')], also: [{ kind: 'damage', yes: false }] });
    expect(plain((await stored(no._id)).claims).map((x) => [x.kind, x.source, x.words])).toEqual([['damage', 'person', []], ['not_finished', 'person', []]]);
  });
  test('a page that reports nothing has asked nothing (an old one); a page that invents a question gets nothing for it', async () => {
    const old = await send({ claims: [claim('damage')] });
    expect([(await stored(old._id)).asked, (await stored(old._id)).claims[0].source]).toEqual([[], 'person']);
    const made = await send({ claims: [claim('not_finished')], also: [{ kind: 'not_finished', yes: true }] });
    expect([(await stored(made._id)).asked, (await stored(made._id)).claims[0].source]).toEqual([[], 'person']);
  });
  test('a Yes without the claim in the list adds nothing: only the list of the person counts', async () => {
    const c = await send({ also: [{ kind: 'damage', yes: true }] });
    expect((await stored(c._id)).claims.map((x) => x.kind)).toEqual(['bad_quality']);
  });
  test('while answering, also in a behaviour case', async () => {
    const c = await newCase(app, customer, (await completed())._id, { kind: 'behaviour', card: 'behaviour', claims: [claim('behaviour')] });
    expect((await answer(app, worker, c._id, { text: TEXT, claims: [claim('damage')], also: [{ kind: 'damage', yes: true }] })).status).toBe(200);
    expect((await stored(c._id, 'answer')).claims[0].source).toBe('model');
    expect(JSON.stringify((await readCase(app, customer, c._id)).body)).not.toMatch(/zumbo|damage/);
  });
  test.each([
    ['not a list', 'yes'], ['no answer', [{ kind: 'damage' }]], ['an unknown kind', [{ kind: 'x', yes: true }]], ['the same twice', [{ kind: 'damage', yes: true }, { kind: 'damage', yes: false }]],
    ['more than two', ['damage', 'came', 'paid'].map((kind) => ({ kind, yes: true }))], ['its own words', [{ kind: 'damage', yes: true, words: ['x'] }]],
  ])('refused: %s', async (_, also) => expect((await openCase(app, customer, (await completed())._id, { also })).status).toBe(400));
});

describe('the other places', () => {
  test('the admin corrects the list: the source of a confirmed question stays, and one with No is not found there', async () => {
    const c = await send({ claims: [claim('bad_quality'), claim('damage')], also: [{ kind: 'damage', yes: true }] });
    await adminPatch(app, admin, c._id, 'claims', { by: 'customer', claims: [claim('damage')], version: await versionOf(c._id) });
    expect((await stored(c._id)).corrected.map((x) => x.source)).toEqual(['model']);
    const no = await send({ also: [{ kind: 'damage', yes: false }] });
    await adminPatch(app, admin, no._id, 'claims', { by: 'customer', claims: [claim('damage')], version: await versionOf(no._id) });
    expect((await stored(no._id)).corrected.map((x) => [x.source, x.words])).toEqual([['admin', []]]);
  });
  test('one of the three old kinds is made from the note of the dispute: nobody was asked, `asked` stays empty', async () => {
    const b = await acceptedBooking(app, customer, worker);
    await act(app, worker, b._id, 'confirm-done');
    expect((await act(app, customer, b._id, 'contest-done', { reasonCode: 'work_not_done', note: TEXT })).status).toBe(200);
    const c = await DisputeCase.findOne({ booking: b._id }).lean();
    expect(c.statement).toMatchObject({ text: TEXT, asked: [] });
    expect(c.statement.claims.some((x) => x.source === 'model')).toBe(false);
  });
  test.each([['a broken model', () => { live.model = { kind: 'x' }; }], ['no model', () => { live.model = null; }], ['a model that throws', () => { live.model = new Proxy({}, { get() { throw new TypeError(TEXT); } }); }]])('%s stops nothing: no question, and he can send', async (_, breakIt) => {
    const lines = [];
    for (const m of ['warn', 'error']) vi.spyOn(console, m).mockImplementation((...a) => lines.push(a.join(' ')));
    breakIt();
    const b = await completed();
    expect(await ask(b)).toEqual({ claims: [{ kind: 'bad_quality', amount: null, who: null, words: [], source: 'card' }] });
    const c = await send({ claims: [claim('damage')], also: [{ kind: 'damage', yes: true }] }, b);
    expect([(await stored(c._id)).asked, (await stored(c._id)).claims[0].source]).toEqual([[], 'person']);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toContain('zumbo');
  });
});
