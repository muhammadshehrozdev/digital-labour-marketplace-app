// Module 6: the reject option in the browser. A customer types 12 irrelevant
// texts (3 per script): each shows no pre-selected trade, no
// "Maybe" card and the "please choose" line ("Choose the trade."). Then 3 relevant texts behave as in A
// word-list trade is pre-selected, a clear classifier word gives a "Maybe" card with that word, an Urdu word-list trade
// is pre-selected. In the English and the Urdu website. The texts come from backend/tests/fixtures/gateExamples.js
// (shared with the backend unit tests). Synthetic accounts, the e2e database only.
import { test, expect } from '@playwright/test';
import { T, registerUser, setLanguage, uniqueEmail } from './helpers.js';
import { E2E_IRRELEVANT, E2E_RELEVANT } from '../../backend/tests/fixtures/gateExamples.js';

const phone = () => `0300${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
const TRADE_NAME = { construction_masonry: { en: 'Construction & Masonry' } };

for (const lang of ['en', 'ur']) {
  test(`the reject option in the ${lang} website: 12 irrelevant texts get no trade; 3 relevant texts`, async ({ browser }) => {
    test.setTimeout(240_000);
    const tl = T(lang);
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const p = await context.newPage();
    await setLanguage(p, lang);
    await registerUser(p, { role: 'customer', name: `E2E M6 Gate Customer ${lang} (synthetic)`, email: uniqueEmail('e2e.m6.gate'), phone: phone(), lang });
    const checked = p.locator('input[name=category]:checked');
    const hint = p.getByTestId('trade-hint');
    const toDetails = async (text) => {
      await p.goto('/job-requests/new');
      if (lang === 'ur') await expect(p.locator('html')).toHaveAttribute('dir', 'rtl');
      await p.getByRole('textbox', { name: tl('jobs.describe.label') }).fill(text);
      await p.getByRole('button', { name: tl('jobs.new.toDetails') }).click();
      await expect(p.getByTestId('job-budget-step')).toBeVisible();
    };

    for (const [script, texts] of Object.entries(E2E_IRRELEVANT)) {
      for (const text of texts) {
        await toDetails(text);
        await expect(p.getByText(tl('jobs.form.chooseTrade'), { exact: true }), `${script}: ${text}`).toBeVisible();
        await expect(checked, `${script}: ${text}`).toHaveCount(0);
        await expect(hint, `${script}: ${text}`).toHaveCount(0);
        await expect(p.getByText(tl('jobs.form.tie'))).toHaveCount(0);
        await expect(p.getByText(tl('jobs.hint.unclear'), { exact: true })).toHaveCount(0);
      }
    }

    for (const r of E2E_RELEVANT) {
      await toDetails(r.text);
      const tile = p.locator(`input[name=category][value=${r.category}]`);
      if (r.source === 'rules') {
        await expect(tile, r.text).toBeChecked();
        await expect(hint).toHaveCount(0);
      } else {
        await expect(checked, r.text).toHaveCount(0);
        await expect(hint).toBeVisible();
        if (lang === 'en') await expect(hint).toContainText(tl('jobs.hint.maybe', { trade: TRADE_NAME[r.category].en }));
        await expect(hint.getByText(r.word, { exact: true })).toBeVisible();
        await hint.getByRole('button', { name: tl('jobs.hint.choose'), exact: true }).click();
        await expect(tile).toBeChecked();
      }
      await expect(p.getByText(tl('jobs.form.chooseTrade'), { exact: true })).toHaveCount(0);
    }
    await context.close();
  });
}
