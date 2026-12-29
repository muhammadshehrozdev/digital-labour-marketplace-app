// Module 9, admin side: the queue, one case with the claim table in all four results, a changed record, questions, a correction,
// the decision, a recording behind a press, and the old kinds. Synthetic words only; the API is a table (mockApi).
import { afterEach, beforeAll, describe, test, expect, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { me, mockApi } from './mockApi';
import { pathname, renderAt } from './renderApp';
import { installSpeech, uninstallSpeech, audios } from './speechMocks';
import { booking, caseLine, CASES_META, claim, found, refused, spoken, SUMMARY } from './module9Fixtures';
import en from '../i18n/dictionaries/en';
import ur from '../i18n/dictionaries/ur';
import urLatn from '../i18n/dictionaries/ur-Latn';
import { lookup } from '../i18n/translate';

const AGREED = { version: 1, by: 'customer', amount: 2500, unit: 'job', quantity: 1, total: 2500, advance: 0 };
const KNOWN = { agreed: AGREED, confirmed: 1000, extra: 300, own: { customer: 2500, worker: 0 }, cancelledBy: null };
const row = (by, kind, extra = {}) => ({ by, kind, amount: null, who: null, words: [], source: 'rules', confirmed: true, result: 'no_record', why: 'nobody_confirmed', refs: [], ...extra });
const adminSpoken = (extra) => ({ ...spoken(), confirmed: true, found: [], corrected: null, recording: null, ...extra, claims: (extra?.claims ?? [claim('bad_quality')]).map((c) => found(c.kind, c)) });
const theCase = (extra = {}) => ({
  _id: 'c1', code: 'DC-2026-000001', kind: 'quality', fromDispute: false, status: 'open', openedBy: 'customer', openedAt: '2026-12-24T09:00:00Z', answerDueAt: '2099-12-27T09:00:00Z', closedAt: null, payment: null, decision: null,
  booking: { _id: 'b1', code: 'BK-2026-000001', skillId: 'elec_wiring', skillName: 'House wiring', preferredDate: '2026-12-22', status: 'completed' },
  people: { customer: { name: 'Sara Khan' }, worker: { name: 'Bilal Ahmed', workerIdCode: 'DLM-2026-000077' } },
  statement: adminSpoken({ text: 'He asked 5000 and water comes out', claims: [{ ...claim('bad_quality'), words: ['water comes out'] }] }), answer: adminSpoken({ card: 'finished', stance: 'disagree', text: 'All done', claims: [claim('finished')] }),
  questions: [], cards: ['bad_quality', 'not_finished', 'finished', 'extra_cost'], decisions: ['right', 'partly_right', 'not_right', 'cannot_say'], canDecide: true, mustAct: 'admin', paymentApplied: null, version: 2, ...extra,
});
const SHEET = (extra = {}) => ({
  claims: [
    row('customer', 'price', { amount: 2500, words: ['2500'], result: 'same', why: 'agreed_amount', refs: ['agreement'] }), row('customer', 'not_paid', { result: 'different', why: 'own_payment_record', refs: ['payments'] }),
    row('customer', 'bad_quality', { words: ['water comes out'], source: 'card', why: 'no_photos' }), row('worker', 'finished', { source: 'admin' }),
  ],
  takenOut: [{ by: 'customer', kind: 'damage', amount: null, who: null }],
  summary: [{ type: 'differ', claims: [claim('not_paid'), claim('paid', 2500)].map((c, i) => ({ ...c, by: ['customer', 'worker'][i] })) }, { type: 'one', claims: [{ ...claim('bad_quality'), by: 'customer' }] }, { type: 'both', claims: [{ ...claim('price', 2500), by: 'customer' }, { ...claim('price', 2500), by: 'worker' }] }],
  missing: ['no_payment_record', 'no_amount:customer', 'no_photos'], suggested: [{ to: 'customer', code: 'how_much' }], known: KNOWN, ...extra,
});
const answerOf = (c = {}, extra = {}) => ({ status: 200, data: {
  case: theCase(c), sheet: SHEET(), record: { state: 'sealed', entries: 3 }, caseRecord: { state: 'sealed', entries: 2, problems: [] }, earlier: { customer: { total: 0, kinds: {} }, worker: { total: 2, kinds: { quality: 2 } } }, ...extra,
} });
const RECORD = { code: 'BK-2026-000001', booking: {}, entries: [], photos: [], payments: [], check: { at: 'x', state: 'sealed', problems: [], waiting: [], before: [] }, receipt: null };
const routes = (extra = {}) => ({
  'GET /auth/me': me('admin'), 'GET /meta/cases': { status: 200, data: CASES_META }, 'GET /admin/reason-templates': { status: 200, data: { templates: [] } },
  'GET /admin/cases/c1': answerOf(), 'GET /admin/bookings/b1': { status: 200, data: { booking: booking({ paymentSummary: { ...SUMMARY, confirmedPaid: 1000 } }) } }, 'GET /bookings/b1/record': { status: 200, data: { record: RECORD } }, ...extra,
});
const open = async (extra) => { const calls = mockApi(routes(extra)); renderAt('/admin/cases/c1'); await screen.findByRole('heading', { name: 'What each person says, next to the record' }); return calls; };
const listRow = (extra = {}) => ({ ...caseLine(), bookingId: 'b1', bookingCode: 'BK-2026-000001', customer: { name: 'Sara Khan' }, worker: { name: 'Bilal Ahmed' }, mustAct: 'admin', canDecide: true, closedAt: null, paymentApplied: null, ...extra });

beforeAll(() => Promise.all([import('../pages/admin/AdminCases'), import('../pages/admin/AdminCase'), import('../pages/admin/AdminPayments'), import('../pages/admin/AdminDisputes'), import('../pages/admin/AdminBookings')]));
afterEach(() => { uninstallSpeech(); vi.restoreAllMocks(); });

describe('the queue', () => {
  const list = (cases, counts = {}) => ({ 'GET /admin/cases': { status: 200, data: { cases, counts: { open: cases.length, ready: 1, oldWithoutCase: 0, ...counts }, page: 1, limit: 25, total: cases.length } } });

  test('code, kind, people, whose turn; the filters are sent; a row opens the whole page; J goes to the next case', async () => {
    const user = userEvent.setup();
    const calls = mockApi(routes({ ...list([listRow(), listRow({ _id: 'c2', code: 'DC-2026-000002', kind: 'behaviour', mustAct: 'worker', canDecide: false })], { oldWithoutCase: 2 }), 'GET /admin/cases/c2': answerOf({ _id: 'c2', code: 'DC-2026-000002' }) }));
    renderAt('/admin/cases');
    const table = await screen.findByRole('table');
    expect(within(table).getByText('You can decide')).toBeInTheDocument();
    expect(within(table).getByText('Bad behaviour')).toBeInTheDocument();
    expect(screen.getByText('2 open, 1 of them can be decided now')).toBeVisible();
    expect(screen.getByText('Old disputes without a case: 2.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open the disputes page' })).toHaveAttribute('href', '/admin/disputes');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Kind' }), 'payment');
    await waitFor(() => expect(calls.filter((c) => c.key === 'GET /admin/cases').at(-1).params).toEqual({ status: 'open', kind: 'payment', page: '1' }));
    await user.click(await screen.findByRole('button', { name: 'Open the case DC-2026-000001' }));
    await screen.findByRole('heading', { name: 'What each person says, next to the record' });
    expect(pathname()).toBe('/admin/cases/c1');
    await user.keyboard('j');
    await waitFor(() => expect(pathname()).toBe('/admin/cases/c2'));
    await user.keyboard('k');
    await waitFor(() => expect(pathname()).toBe('/admin/cases/c1'));
  });

  test('a decision that is not finished says so in its row', async () => {
    mockApi(routes(list([listRow({ status: 'decided', decision: { result: 'received', amount: null }, mustAct: null, canDecide: false, paymentApplied: false, unfinished: true })])));
    renderAt('/admin/cases');
    expect(within(await screen.findByRole('table')).getByText('Decided, but not finished. Open it.')).toBeInTheDocument();
  });

  test('nothing to do: a friendly line', async () => {
    mockApi(routes(list([])));
    renderAt('/admin/cases');
    expect(await screen.findByText('No cases here')).toBeVisible();
  });
});

describe('one case', () => {
  test('the claim table: all results in words with the reason; own words marked; what was taken out; the short sentences', async () => {
    await open();
    const table = screen.getByRole('table', { name: 'What each person says, next to the record' });
    const rows = within(table).getAllByRole('row').slice(1);
    const cells = (i) => within(rows[i]).getAllByRole('cell').map((x) => x.textContent);
    expect(cells(0).join(' | ')).toBe('customer | The agreed price was Rs 2,500 | “2500” | Rs 2,500 for the whole job | Both agreed in the app: Rs 2,500 for the whole job. | The record says the same');
    expect(cells(1).at(-1)).toBe('The record says something else');
    expect(cells(1)[4]).toBe('The same person wrote down or confirmed payments of Rs 2,500 in the app.');
    expect(cells(2)[2]).toContain('water comes out');
    expect(cells(2).at(-1)).toBe('No record of this');
    expect(cells(3)[2]).toBe('Added by an admin');
    expect(screen.getByText('"No record of this" is the most common answer. It is held against nobody.')).toBeVisible();
    expect(screen.getByText('The website had also picked out, and the person took it out: Something was damaged or lost')).toBeVisible();
    expect(screen.getByText('They differ. The customer says: Money was not paid. The worker says: Rs 2,500 was paid.')).toBeVisible();
    expect(screen.getByText('Only the customer says: The work is bad.')).toBeVisible();
    expect(screen.getByText('Both say: The agreed price was Rs 2,500.')).toBeVisible();
    expect(screen.getByText('The customer speaks of money but names no amount.')).toBeVisible();
    expect(document.querySelector('mark')?.textContent).toBe('water comes out'); // in the whole text of the customer
    expect(screen.getByText('The work record of this booking is in order.')).toBeVisible();
    expect(screen.getByText('Against the worker: 2')).toBeVisible();
    expect(screen.getByText('This number decides nothing. Look only at this case.')).toBeVisible();
  });

  test('the reasons name the amount that fits, a decision of an admin, and a booking without a record in its own words', async () => {
    const why = (kind, extra) => row('customer', kind, extra);
    await open({ 'GET /admin/cases/c1': answerOf({}, { sheet: SHEET({ claims: [
      why('paid', { amount: 700, result: 'same', why: 'confirmed_payment' }), why('extra_cost', { result: 'same', why: 'confirmed_payment' }), { ...why('paid', { result: 'same', why: 'confirmed_payment' }), by: 'worker' },
      why('not_paid', { why: 'decided_before' }), why('came', { result: 'not_checked', why: 'record_none' }), why('damage', { result: 'not_checked', why: 'record_waiting' }), why('finished', { result: 'not_checked', why: 'record_changed' }),
    ] }) }) });
    for (const words of ['A payment that both people confirmed: Rs 700.', 'A payment that both people confirmed: Rs 300.', 'A payment that both people confirmed: Rs 1,000.', /An admin has already decided about a payment here/, /This booking has no work record/, /The last step is just being sealed, so/, /The work record is not in order, so/]) expect(screen.getByText(words)).toBeInTheDocument();
  });

  test('an answer with the voice alone: with its recording, and while it is still missing', async () => {
    const silent = { card: null, stance: null, text: '', claims: [] };
    const first = await open({ 'GET /admin/cases/c1': answerOf({ kind: 'behaviour', answer: adminSpoken({ ...silent, recording: { _id: 'r1', status: 'kept', seconds: 9, at: 'x', canHear: true } }), questions: [{ _id: 'q1', to: 'customer', code: 'when', text: '', askedAt: '2026-12-25T00:00:00Z', dueAt: '2026-12-28T00:00:00Z', reply: { at: '2026-12-26T00:00:00Z', text: '', recording: null } }] }) });
    expect(first.length).toBeGreaterThan(0);
    expect(screen.getByText('This person answered with the voice, without words.')).toBeVisible();
    expect(screen.getByText('This person wanted to answer with the voice. No recording has arrived yet.')).toBeVisible();
  });

  test('a changed record: a clear warning, and nothing is compared; the record of the case itself is checked too', async () => {
    await open({ 'GET /admin/cases/c1': answerOf({}, { sheet: SHEET({ claims: [row('customer', 'price', { amount: 2500, result: 'not_checked', why: 'record_changed' })], missing: ['record_not_usable'] }), record: { state: 'changed', entries: 3 }, caseRecord: { state: 'changed', entries: 2, problems: [{ code: 'entry_changed' }] } }) });
    expect(screen.getByText(/Something in this record was changed after it was sealed\. Do not rely on it/)).toBeVisible();
    expect(screen.getByText('Not compared')).toBeVisible();
    expect(screen.getByText('The work record is not in order, so nothing is compared.')).toBeVisible();
    expect(screen.getByText(/The record of this case is not in order \(something was changed\)/)).toBeVisible();
  });

  test('a ready question fills the form; own words are possible; the reply is shown', async () => {
    const user = userEvent.setup();
    const q = { _id: 'q1', to: 'worker', code: 'when', text: '', askedAt: '2026-12-25T00:00:00Z', dueAt: '2026-12-28T00:00:00Z', reply: { at: '2026-12-26T00:00:00Z', text: 'On Monday', recording: null } };
    const calls = await open({ 'GET /admin/cases/c1': answerOf({ questions: [q] }), 'POST /admin/cases/c1/questions': answerOf({ questions: [q] }) });
    expect(screen.getByText('On Monday')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Ask the customer: How much money was it?' }));
    const dialog = screen.getByRole('dialog', { name: 'Ask something' });
    expect(within(dialog).getByRole('radio', { name: /customer/ })).toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: 'Send the question' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/cases/c1/questions').body).toEqual({ to: 'customer', code: 'how_much' }));
    await user.click(await screen.findByRole('button', { name: 'Ask something' }));
    await user.click(screen.getByRole('radio', { name: /worker/ }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Which question?' }), 'own');
    await user.type(screen.getByRole('textbox', { name: /Your question/ }), 'Who bought the paint?');
    await user.click(screen.getByRole('button', { name: 'Send the question' }));
    await waitFor(() => expect(calls.filter((c) => c.key === 'POST /admin/cases/c1/questions').at(-1).body).toEqual({ to: 'worker', text: 'Who bought the paint?' }));
  });

  test('correcting the sentences of one person; the version that was looked at is sent', async () => {
    const user = userEvent.setup();
    const calls = await open({ 'PATCH /admin/cases/c1/claims': answerOf() });
    await user.click(screen.getByRole('button', { name: 'Correct the sentences of the customer' }));
    const dialog = screen.getByRole('dialog', { name: 'Correct the sentences of the customer' });
    await user.click(within(dialog).getByRole('button', { name: 'Not said: The work is bad' }));
    expect(within(dialog).getByText('No sentence is left.')).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Add something' }));
    await user.click(await screen.findByRole('radio', { name: /Something was damaged or lost/ }));
    await user.click(screen.getByRole('button', { name: 'Add this' }));
    await user.click(screen.getByRole('button', { name: 'Save the correction' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'PATCH /admin/cases/c1/claims').body).toEqual({ by: 'customer', claims: [claim('damage')], version: 2 }));
  });

  test('a decision: a choice and a note are needed; it is sent with the version; the result stands on the page', async () => {
    const user = userEvent.setup();
    const calls = await open({ 'PATCH /admin/cases/c1/decision': answerOf({ status: 'decided', canDecide: false, decisions: [], decision: { result: 'partly_right', amount: null, note: 'One wall needs new paint.', at: '2026-12-26T00:00:00Z' } }) });
    const form = screen.getByRole('region', { name: 'Your decision' });
    expect(within(form).getAllByRole('radio').map((r) => r.value)).toEqual(['right', 'partly_right', 'not_right', 'cannot_say']);
    expect(within(form).getAllByRole('radio').some((r) => r.checked)).toBe(false); // nothing is proposed
    await user.click(within(form).getByRole('button', { name: 'Save the decision' }));
    expect(within(form).getByText('Choose a decision.')).toBeVisible();
    await user.click(within(form).getByRole('radio', { name: /partly right/ }));
    await user.click(within(form).getByRole('button', { name: 'Save the decision' }));
    expect(within(form).getByText('Write a note of at least 5 characters.')).toBeVisible();
    await user.type(within(form).getByRole('textbox', { name: /Why do you decide this/ }), 'One wall needs new paint.');
    await user.click(within(form).getByRole('button', { name: 'Save the decision' }));
    expect(await screen.findByRole('heading', { name: 'Decision: the complaint is partly right' })).toBeVisible();
    expect(calls.find((c) => c.key === 'PATCH /admin/cases/c1/decision').body).toEqual({ decision: 'partly_right', note: 'One wall needs new paint.', version: 2 });
    expect(screen.queryByRole('region', { name: 'Your decision' })).toBeNull();
  });

  test('a payment decision with an amount; when it did not reach the payment record, "Apply again"', async () => {
    const user = userEvent.setup();
    const pay = { kind: 'payment', payment: { id: 'p1', amount: 2500, recordedBy: 'customer' }, decisions: ['received', 'not_received', 'other_amount', 'cannot_say'] };
    const decided = { ...pay, status: 'decided', canDecide: false, decisions: [], unfinished: false, decision: { result: 'other_amount', amount: 2000, note: 'Both said so.', at: '2026-12-26T00:00:00Z' } };
    const calls = await open({ 'GET /admin/cases/c1': answerOf(pay), 'PATCH /admin/cases/c1/decision': answerOf({ ...decided, paymentApplied: false, unfinished: true }), 'POST /admin/cases/c1/apply': answerOf({ ...decided, paymentApplied: true }) });
    const form = screen.getByRole('region', { name: 'Your decision' });
    await user.click(within(form).getByRole('radio', { name: /The amount was another one/ }));
    await user.type(within(form).getByRole('textbox', { name: /Why do you decide this/ }), 'Both said so.');
    await user.click(within(form).getByRole('button', { name: 'Save the decision' }));
    expect(within(form).getByText('Write the amount of the decision.')).toBeVisible();
    await user.type(within(form).getByRole('textbox', { name: 'Amount of the decision' }), '2000');
    await user.click(within(form).getByRole('button', { name: 'Save the decision' }));
    expect(await screen.findByText('The decision is saved, but it has not reached the payment record yet.')).toBeVisible();
    expect(calls.find((c) => c.key === 'PATCH /admin/cases/c1/decision').body).toEqual({ decision: 'other_amount', amount: 2000, note: 'Both said so.', version: 2 });
    await user.click(screen.getByRole('button', { name: 'Apply again' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Apply again' })).toBeNull());
  });

  test('before the answer and before the three days are over the decision is closed, and it says until when', async () => {
    await open({ 'GET /admin/cases/c1': answerOf({ answer: null, canDecide: false, mustAct: 'worker' }) });
    expect(screen.getByText(/The other person can answer until .* You can decide after the answer or after this day\./)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Save the decision' })).toBeNull();
    expect(screen.getByText(/The worker has not answered yet\. Time until/)).toBeVisible();
  });

  test('a behaviour case: the warning above the note', async () => {
    await open({ 'GET /admin/cases/c1': answerOf({ kind: 'behaviour' }) });
    expect(screen.getByText('Both people read this note. Do not repeat what was told only to you.')).toBeVisible();
  });

  test('an old dispute is decided, but its case is still open: no second decision, "Apply again" closes it', async () => {
    const user = userEvent.setup();
    const old = { kind: 'completion_contested', fromDispute: true, canDecide: false, unfinished: true };
    await open({ 'GET /admin/cases/c1': answerOf(old), 'POST /admin/cases/c1/apply': answerOf({ ...old, status: 'decided', unfinished: false, decision: { result: 'work_done', amount: null, note: 'Both spoke.', at: '2026-12-26T00:00:00Z' } }) });
    expect(screen.getByText('The dispute is decided, but its case is still open.')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Your decision' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Apply again' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Apply again' })).toBeNull());
  });

  test('two admins at once: the case is read again, the note stays, and the next press sends the new version', async () => {
    const user = userEvent.setup();
    let reads = 0;
    const calls = await open({ 'GET /admin/cases/c1': () => { reads += 1; return answerOf(reads === 1 ? {} : { version: 3 }); }, 'PATCH /admin/cases/c1/decision': refused(409, 'CASE_CHANGED'), 'PATCH /admin/cases/c1/claims': refused(409, 'CASE_CHANGED') });
    const form = screen.getByRole('region', { name: 'Your decision' });
    await user.click(within(form).getByRole('radio', { name: /do not show it/ }));
    await user.type(within(form).getByRole('textbox', { name: /Why do you decide this/ }), 'Nothing shows it.');
    await user.click(within(form).getByRole('button', { name: 'Save the decision' }));
    expect(await screen.findByText(en.errors.CASE_CHANGED)).toBeVisible();
    expect(within(form).getByRole('textbox', { name: /Why do you decide this/ })).toHaveValue('Nothing shows it.');
    await user.click(within(form).getByRole('button', { name: 'Save the decision' }));
    const versions = (key) => calls.filter((c) => c.key === key).map((c) => c.body.version);
    await waitFor(() => expect(versions('PATCH /admin/cases/c1/decision')).toEqual([2, 3]));
    await user.click(screen.getByRole('button', { name: 'Correct the sentences of the customer' }));
    await user.click(screen.getByRole('button', { name: 'Save the correction' }));
    await waitFor(() => expect(versions('PATCH /admin/cases/c1/claims')).toEqual([3]));
    await waitFor(() => expect(reads).toBeGreaterThan(3));
    expect(screen.getByRole('dialog', { name: 'Correct the sentences of the customer' })).toBeVisible();
  });

  test('another admin has decided meanwhile: the page shows that decision', async () => {
    const user = userEvent.setup();
    let reads = 0;
    const decided = answerOf({ status: 'decided', canDecide: false, decisions: [], decision: { result: 'right', amount: null, note: 'Decided by another admin.', at: '2026-12-26T00:00:00Z' } });
    await open({ 'GET /admin/cases/c1': () => { reads += 1; return reads === 1 ? answerOf() : decided; }, 'PATCH /admin/cases/c1/decision': refused(409, 'CASE_CLOSED') });
    const form = screen.getByRole('region', { name: 'Your decision' });
    await user.click(within(form).getByRole('radio', { name: /do not show it/ }));
    await user.type(within(form).getByRole('textbox', { name: /Why do you decide this/ }), 'Nothing shows it.');
    await user.click(within(form).getByRole('button', { name: 'Save the decision' }));
    expect(await screen.findByText('Decided by another admin.')).toBeVisible();
    expect(screen.getByText(en.errors.CASE_CLOSED)).toBeVisible();
  });

  test('a recording is behind a press and says that listening is logged; nothing is loaded before', async () => {
    const user = userEvent.setup();
    installSpeech();
    await open({ 'GET /admin/cases/c1': answerOf({ statement: adminSpoken({ text: 'x', recording: { _id: 'r1', status: 'kept', seconds: 9, at: 'x', canHear: true } }) }) });
    expect(screen.getByText('Voice recording, 9 seconds')).toBeVisible();
    expect(screen.getByText('Every time you listen is written to the audit log.')).toBeVisible();
    expect(audios).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Listen to the recording' }));
    await waitFor(() => expect(audios[0].src).toContain('/cases/c1/recordings/r1/file'));
  });

  test('an old kind: the old decisions, through the old way; it may be decided at once', async () => {
    const user = userEvent.setup();
    const calls = await open({
      'GET /admin/cases/c1': answerOf({ kind: 'completion_contested', fromDispute: true, answer: null, decisions: ['work_done', 'not_done_worker_fault', 'not_done_no_fault'], mustAct: 'worker' }),
      'PATCH /admin/bookings/b1/dispute': { status: 200, data: { booking: booking() } },
    });
    expect(screen.getByText(/The other person may still answer until/)).toBeVisible();
    const form = screen.getByRole('region', { name: 'Your decision' });
    await user.click(within(form).getByRole('radio', { name: new RegExp(en.booking.dispute.decision.not_done_no_fault.replace('Decision: ', '')) }));
    await user.type(within(form).getByRole('textbox', { name: /Why do you decide this/ }), 'Nobody could show it.');
    await user.click(within(form).getByRole('button', { name: 'Save the decision' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'PATCH /admin/bookings/b1/dispute').body).toEqual({ decision: 'not_done_no_fault', note: 'Nobody could show it.' }));
    expect(calls.filter((c) => c.key === 'GET /admin/cases/c1').length).toBeGreaterThan(1); // the case is read again
  });
});

describe('the other admin pages', () => {
  test('Payments: the new text in the place of the old one; the drawer links to the case', async () => {
    const user = userEvent.setup();
    const pay = { _id: 'p1', kind: 'final', amount: 2500, method: 'cash', paidOn: '2026-12-22', recordedBy: 'customer', status: 'disputed', disputeReason: 'not_received' };
    const b = booking({ payments: [pay], paymentSummary: { ...SUMMARY, disputed: 2500, records: 1, state: 'has_dispute' }, cases: [caseLine({ kind: 'payment', payment: 'p1' })] });
    mockApi(routes({ 'GET /admin/payments': { status: 200, data: { bookings: [b], total: 1, page: 1, limit: 20, counts: { disputed: 1 } } }, 'GET /admin/bookings/b1': { status: 200, data: { booking: b } } }));
    renderAt('/admin/payments');
    expect(await screen.findByText(/A payment that is marked as not right can become a case/)).toBeVisible();
    expect(screen.queryByText(en.wage.admin.payments.readOnly)).toBeNull();
    await user.click(await screen.findByRole('button', { name: /BK-2026-000001/ }));
    expect(await screen.findByRole('link', { name: 'An admin is asked about this payment.' })).toHaveAttribute('href', '/admin/cases/c1');
  });

  test('Disputes stays, with a link to the cases; both are in the menu', async () => {
    mockApi(routes({ 'GET /admin/disputes': { status: 200, data: { disputes: [], total: 0 } } }));
    renderAt('/admin/disputes');
    expect(await screen.findByRole('link', { name: 'Open the cases' })).toHaveAttribute('href', '/admin/cases');
    expect(screen.getByRole('link', { name: 'Cases' })).toHaveAttribute('href', '/admin/cases');
  });
});

test('every reason, result, missing thing and audit action has words in all three languages', () => {
  const why = ['nothing_agreed', 'no_amount', 'agreed_amount', 'older_version', 'offer_in_app', 'said_outside', 'higher_agreement', 'confirmed_payment', 'own_payment_record', 'not_confirmed_or_other_amount', 'no_payment', 'part_or_not_confirmed',
    'other_pressed_done', 'own_press_done', 'own_admission', 'own_report', 'nobody_confirmed', 'other_admitted', 'other_cancelled', 'other_reported', 'own_contest', 'other_contested', 'not_cancelled', 'cancelled', 'decided_before', 'record_none', 'record_waiting', 'record_not_usable', 'look_at_photos', 'no_photos', 'look_at_day', 'not_in_records'];
  const keys = [...why.map((k) => `why.${k}`), ...['same', 'different', 'no_record', 'not_checked'].map((k) => `result.${k}`), ...['no_answer', 'record_not_usable', 'nothing_agreed', 'no_amount', 'no_payment_record', 'only_own_payment_record', 'no_photos'].map((k) => `missing.${k}`)];
  const actions = ['case_opened', 'case_answered', 'case_question', 'case_replied', 'case_withdrawn', 'case_decided', 'case_claims_corrected', 'case_recording_added', 'case_recording_deleted', 'case_recording_heard', 'case_sealed', 'payment_decided'];
  for (const dict of [en, ur, urLatn]) {
    for (const key of keys) expect(typeof lookup(dict, `cases.admin.${key}`), key).toBe('string');
    for (const action of actions) expect(typeof lookup(dict, `adminx.actions.${action}`), action).toBe('string');
  }
});
