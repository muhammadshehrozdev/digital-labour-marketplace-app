// Module 9: "Did you also say this?" in the case flow, and the admin's line. The answers of the server are synthetic.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { CLAIMS } from '../../../backend/config/claims.js';
import { ClaimTable } from '../features/cases/AdminParts';
import { CONTRARY, mergeClaims, withReplies } from '../features/cases/caseText';
import { LanguageProvider } from '../i18n';
import en from '../i18n/dictionaries/en';
import ur from '../i18n/dictionaries/ur';
import urLatn from '../i18n/dictionaries/ur-Latn';
import { mockApi } from './mockApi';
import { asCustomer, asWorker, caseRoute, claim, detail, found, personCase, spoken } from './module9Fixtures';
import { renderAt } from './renderApp';

const OPEN = { caseActions: { open: ['quality', 'overcharge', 'damage', 'behaviour'], payments: [] } };
const DAMAGE = { kind: 'damage', amount: null, who: null, words: ['zumbo'] };
const EXTRA = { kind: 'extra_cost', amount: 700, who: null, words: ['karmo'] };
const TITLE = 'Did you also say this?';
beforeAll(() => Promise.all([import('../pages/booking/BookingDetail'), import('../pages/cases/ReportProblem'), import('../pages/cases/CasePage')]));
beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

const flow = () => screen.getByTestId('case-flow');
const button = (name) => screen.getByRole('button', { name });
const card = (name) => within(flow()).getByRole('radio', { name });
const listed = () => within(screen.getByTestId('claims')).getAllByRole('listitem').map((li) => li.querySelector('p').textContent.trim());
const sentBody = (calls) => calls.find((c) => c.key === 'POST /bookings/b1/cases').body;
// also: text -> the questions of the server
const report = (also) => mockApi(asCustomer({
  ...detail(OPEN),
  'POST /cases/understand': (config, body) => { const list = typeof also === 'function' ? also(body.text) : also; return { status: 200, data: { claims: [found('bad_quality', { source: 'card' })], ...(list ? { also: list } : {}) } }; },
  'POST /bookings/b1/cases': (config, body) => ({ status: 201, data: { case: personCase({ statement: spoken({ card: body.card, text: body.text, claims: body.claims, recording: null }) }) } }),
}));
async function toWords(user, words = 'Water comes out') {
  await user.click(await screen.findByRole('radio', { name: /The work is bad or not complete/ }));
  await user.click(button('Next'));
  await user.click(card(/The work is bad/));
  await user.click(button('Next'));
  await user.type(screen.getByRole('textbox', { name: /Tell it in your own words/ }), words);
  await user.click(button('Next'));
}

describe('the question', () => {
  test('one more step with the sentence; nothing is chosen in advance; without a choice it says so; Yes puts it into the list and is sent', async () => {
    const user = userEvent.setup();
    const calls = report([DAMAGE]);
    renderAt('/bookings/b1/problem');
    await toWords(user);
    expect(await screen.findByRole('heading', { name: TITLE })).toHaveFocus();
    expect(screen.getByText('Step 4 of 6')).toBeVisible();
    expect(screen.getByTestId('also')).toHaveTextContent('Something was damaged or lost');
    expect(screen.getByText(en.cases.also.hint)).toBeVisible();
    expect(within(flow()).getAllByRole('radio').map((r) => [r.value, r.checked])).toEqual([['yes', false], ['no', false]]);
    await user.click(button('Next'));
    expect(screen.getByText('Choose one card first.')).toBeVisible();
    await user.click(card(/Yes, I said this/));
    expect(screen.queryByText('Choose one card first.')).toBeNull();
    await user.click(button('Next'));
    expect(screen.getByRole('heading', { name: 'Did we understand you right?' })).toHaveFocus();
    expect(listed()).toEqual(['The work is bad', 'Something was damaged or lost']);
    await user.click(button('Next'));
    await user.click(button('Send to the admin'));
    await screen.findByText('Sent. Thank you for telling us.');
    expect(sentBody(calls)).toEqual({ kind: 'quality', card: 'bad_quality', text: 'Water comes out', claims: [claim('bad_quality'), claim('damage')], also: [{ kind: 'damage', yes: true }] });
  });

  test('No adds nothing; Back shows the answer again, and it can be changed', async () => {
    const user = userEvent.setup();
    const calls = report([DAMAGE]);
    renderAt('/bookings/b1/problem');
    await toWords(user);
    await screen.findByRole('heading', { name: TITLE });
    await user.click(card(/No, I did not say this/));
    await user.click(button('Next'));
    expect(listed()).toEqual(['The work is bad']);
    await user.click(button('Back'));
    expect(card(/No, I did not say this/)).toBeChecked();
    await user.click(button('Back'));
    await user.click(button('Next')); // the same words: nobody is asked again, and the answer is still there
    expect(card(/No, I did not say this/)).toBeChecked();
    expect(calls.filter((c) => c.key === 'POST /cases/understand')).toHaveLength(1);
    await user.click(card(/Yes, I said this/));
    await user.click(button('Next'));
    expect(listed()).toHaveLength(2);
    await user.click(button('Back'));
    await user.click(card(/No, I did not say this/));
    await user.click(button('Next'));
    await user.click(button('Next'));
    await user.click(button('Send to the admin'));
    await screen.findByText('Sent. Thank you for telling us.');
    expect(sentBody(calls)).toMatchObject({ claims: [claim('bad_quality')], also: [{ kind: 'damage', yes: false }] });
  });

  test('two questions, one after the other; a Yes can be taken out again, or get another amount', async () => {
    const user = userEvent.setup();
    const calls = report([EXTRA, DAMAGE]);
    renderAt('/bookings/b1/problem');
    await toWords(user);
    await screen.findByRole('heading', { name: TITLE });
    expect(screen.getByTestId('also')).toHaveTextContent('Rs 700 extra for work or material');
    await user.click(card(/Yes, I said this/));
    await user.click(button('Next'));
    expect(screen.getByText('Step 5 of 7')).toBeVisible();
    expect(screen.getByTestId('also')).toHaveTextContent('Something was damaged or lost');
    expect(within(flow()).getAllByRole('radio').some((r) => r.checked)).toBe(false);
    await user.click(card(/Yes, I said this/));
    await user.click(button('Next'));
    expect(listed()).toHaveLength(3);
    await user.click(button('I did not say this: Something was damaged or lost'));
    expect(listed()).toHaveLength(2);
    await user.click(button('Change the amount: Rs 700 extra for work or material'));
    const amount = within(screen.getByRole('dialog')).getByRole('textbox', { name: /How much money/ });
    await user.clear(amount);
    await user.type(amount, '750');
    await user.click(button('Save the amount'));
    expect(listed()).toEqual(['The work is bad', 'Rs 750 extra for work or material']);
    await user.click(button('Next'));
    await user.click(button('Send to the admin'));
    await screen.findByText('Sent. Thank you for telling us.');
    expect(sentBody(calls)).toMatchObject({ claims: [claim('bad_quality'), claim('extra_cost', 750)], also: [{ kind: 'extra_cost', yes: true }, { kind: 'damage', yes: false }] }); // the one that he took out counts as No
  });

  test('a Yes that was taken out of the list comes back with another Yes', async () => {
    const user = userEvent.setup();
    report([DAMAGE]);
    renderAt('/bookings/b1/problem');
    await toWords(user);
    await screen.findByRole('heading', { name: TITLE });
    await user.click(card(/Yes, I said this/));
    await user.click(button('Next'));
    await user.click(button('I did not say this: Something was damaged or lost'));
    expect(listed()).toEqual(['The work is bad']);
    await user.click(button('Back'));
    expect(card(/No, I did not say this/)).toBeChecked(); // "I did not say this" in the list is the same answer as No
    await user.click(card(/Yes, I said this/));
    await user.click(button('Next'));
    expect(listed()).toEqual(['The work is bad', 'Something was damaged or lost']);
  });

  test('the contrary of what he has added himself is not asked', async () => {
    const user = userEvent.setup();
    report((text) => (text.includes('more') ? [{ kind: 'finished', amount: null, who: null, words: ['zumbo'] }, EXTRA] : []));
    renderAt('/bookings/b1/problem');
    await toWords(user);
    await screen.findByRole('heading', { name: 'Did we understand you right?' });
    await user.click(button('Add something'));
    const dialog = screen.getByRole('dialog', { name: 'Add something' });
    await user.click(within(dialog).getByRole('radio', { name: new RegExp(en.cases.claim.not_finished) }));
    await user.click(within(dialog).getByRole('button', { name: 'Add this' }));
    await user.click(button('Back'));
    await user.type(screen.getByRole('textbox', { name: /Tell it in your own words/ }), ' more');
    await user.click(button('Next'));
    expect(await screen.findByRole('heading', { name: TITLE })).toBeVisible();
    expect(screen.getByTestId('also')).toHaveTextContent('Rs 700 extra for work or material'); // the other question still comes
    expect(screen.getByText('Step 4 of 6')).toBeVisible();
  });

  test('other words: the answer to a question that no longer comes is forgotten, and a kind that he has added himself is not asked', async () => {
    const user = userEvent.setup();
    const calls = report((text) => (text.includes('more') ? [EXTRA] : [DAMAGE]));
    renderAt('/bookings/b1/problem');
    await toWords(user);
    await screen.findByRole('heading', { name: TITLE });
    await user.click(card(/Yes, I said this/));
    await user.click(button('Next'));
    await user.click(button('Add something'));
    const dialog = screen.getByRole('dialog', { name: 'Add something' });
    await user.click(within(dialog).getByRole('radio', { name: /Extra work or material/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Add this' }));
    await user.click(button('Back'));
    await user.click(button('Back'));
    await user.type(screen.getByRole('textbox', { name: /Tell it in your own words/ }), ' more');
    await user.click(button('Next'));
    expect(await screen.findByRole('heading', { name: 'Did we understand you right?' })).toBeVisible();
    expect(listed()).toEqual(['The work is bad', 'Extra work or material costs extra']);
    await user.click(button('Next'));
    await user.click(button('Send to the admin'));
    await screen.findByText('Sent. Thank you for telling us.');
    expect(sentBody(calls)).not.toHaveProperty('also');
  });

  test.each([['no field', undefined], ['an empty list', []]])('a server that asks nothing (%s): five steps as before, and nothing more is sent', async (_, also) => {
    const user = userEvent.setup();
    const calls = report(also);
    renderAt('/bookings/b1/problem');
    await toWords(user);
    expect(await screen.findByRole('heading', { name: 'Did we understand you right?' })).toBeVisible();
    expect(screen.getByText('Step 4 of 5')).toBeVisible();
    await user.click(button('Next'));
    await user.click(button('Send to the admin'));
    await screen.findByText('Sent. Thank you for telling us.');
    expect(Object.keys(sentBody(calls))).toEqual(['kind', 'card', 'text', 'claims']);
  });

  test('while answering too', async () => {
    const user = userEvent.setup();
    const calls = mockApi(asWorker({
      ...caseRoute({ me: 'worker', needsMe: true, otherName: 'Sara K.', answerDueAt: '2099-01-01T00:00:00Z', actions: { answer: true, withdraw: false, reply: [], record: [], deleteRecording: true } }),
      'POST /cases/understand': { status: 200, data: { claims: [found('finished', { source: 'card' })], also: [EXTRA] } },
      'POST /cases/c1/answer': { status: 200, data: { case: personCase({ me: 'worker', answered: true }) } },
    }));
    renderAt('/worker/jobs/b1/cases/c1');
    await user.click(await screen.findByRole('button', { name: 'Tell your side' }));
    await user.click(card(/I do not agree/));
    await user.click(button('Next'));
    await user.click(card(new RegExp(en.cases.claim.finished)));
    await user.click(button('Next'));
    await user.type(screen.getByRole('textbox', { name: /Tell it in your own words/ }), 'I did it');
    await user.click(button('Next'));
    expect(await screen.findByRole('heading', { name: TITLE })).toBeVisible();
    await user.click(card(/Yes, I said this/));
    await user.click(button('Next'));
    await user.click(button('Next'));
    await user.click(button('Send to the admin'));
    await vi.waitFor(() => expect(calls.find((c) => c.key === 'POST /cases/c1/answer')?.body).toMatchObject({ claims: [claim('finished'), claim('extra_cost', 700)], also: [{ kind: 'extra_cost', yes: true }] }));
  });
});

test('the contraries that the website knows are those of the server', () => {
  expect(CONTRARY).toEqual(Object.fromEntries(Object.entries(CLAIMS).filter(([, c]) => c.opposite).map(([kind, c]) => [kind, c.opposite])));
});

describe('the admin', () => {
  const line = (kind, source, words = []) => ({ by: 'customer', kind, amount: null, who: null, words, source, confirmed: true, result: 'not_checked', reason: 'photos', refs: {} });
  const sheet = (claims) => ({ claims, takenOut: [], known: { agreed: null, confirmed: 0, extra: 0, own: { customer: 0, worker: 0 }, cancelledBy: null } });
  test('one line under a sentence that came from a question; none under the others', () => {
    render(<LanguageProvider><ClaimTable sheet={sheet([line('bad_quality', 'card'), line('damage', 'model', ['zumbo']), line('finished', 'person')])} day="2026-12-22" /></LanguageProvider>);
    const asked = screen.getAllByText(en.cases.admin.table.asked);
    expect(asked).toHaveLength(1);
    expect(asked[0].closest('td, li, tr')).toHaveTextContent('Something was damaged or lost');
    expect(screen.getByText('“zumbo”')).toBeInTheDocument();
  });
});

describe('the texts', () => {
  test.each([['ur', ur], ['ur-Latn', urLatn]])('in %s: the question, the two answers and the hint', async (lang, d) => {
    const user = userEvent.setup();
    report([DAMAGE]);
    renderAt('/bookings/b1/problem', { language: lang });
    await user.click(await screen.findByRole('radio', { name: new RegExp(d.cases.kind.quality) }));
    await user.click(button(d.cases.step.next));
    await user.click(card(new RegExp(d.cases.claim.bad_quality)));
    await user.click(button(d.cases.step.next));
    await user.type(screen.getByRole('textbox'), 'x y z');
    await user.click(button(d.cases.step.next));
    expect(await screen.findByRole('heading', { name: d.cases.also.title })).toBeVisible();
    expect(screen.getByText(d.cases.also.hint)).toBeVisible();
    for (const answer of ['yes', 'no']) expect(card(new RegExp(d.cases.also[answer]))).not.toBeChecked();
    expect(screen.getByTestId('also')).toHaveTextContent(d.cases.claim.damage);
  });
  test('no number, no praise and no pressure in the question', () => {
    for (const d of [en, ur, urLatn]) for (const text of [...Object.values(d.cases.also), d.cases.admin.table.asked, d.help.field.cases.also, ...Object.values(d.help.option.caseAlso)]) expect(text).not.toMatch(/\d|%|\b(smart|score|percent|probably)\b/i);
  });
});

test('withReplies: only a Yes to this very question adds its sentence', () => {
  const key = JSON.stringify(['damage', null, null]);
  expect(withReplies([], [DAMAGE], { [key]: 'yes' })).toEqual([{ ...DAMAGE, source: 'model' }]);
  for (const replies of [{}, { [key]: 'no' }, { [JSON.stringify(['damage', 5, null])]: 'yes' }]) expect(withReplies([], [DAMAGE], replies)).toEqual([]);
  expect(mergeClaims(withReplies([], [EXTRA], { [JSON.stringify(['extra_cost', 700, null])]: 'yes' }), { removed: [], added: [claim('extra_cost', 750)] })).toEqual([{ ...claim('extra_cost', 750), words: ['karmo'], source: 'person' }]);
});
