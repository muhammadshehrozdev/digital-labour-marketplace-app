// Every dialog opens in the middle of the screen, at 1280 px and at 360 px. The global reset
// `* { margin: 0; }` had removed the browser's `margin: auto` of a modal <dialog> (it stuck to the top-left corner).
// Checked in a real browser: What's new (footer), the command palette, and one confirm dialog (leaving "Describe a
// job" with unsaved words), whose buttons show their whole labels. Synthetic account, the e2e database only.
import { test, expect } from '@playwright/test';
import { T, registerUser, setLanguage, uniqueEmail } from './helpers.js';

const t = T('en');
const WIDTHS = [{ width: 1280, height: 800 }, { width: 360, height: 740 }];

// The dialog's box is in the middle: the gaps left and right are equal, and so are the gaps above and below (a dialog
// taller than the screen is capped by max-block-size, so the gaps stay equal too). 2 px for rounding.
async function expectCentred(page, dialog, what) {
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(400); // the opening animation moves the box by a few pixels
  const box = await dialog.boundingBox();
  const view = page.viewportSize();
  const [left, right] = [box.x, view.width - (box.x + box.width)];
  const [top, bottom] = [box.y, view.height - (box.y + box.height)];
  expect(Math.abs(left - right), `${what} at ${view.width} px: left ${left}, right ${right}`).toBeLessThanOrEqual(2);
  expect(Math.abs(top - bottom), `${what} at ${view.width} px: top ${top}, bottom ${bottom}`).toBeLessThanOrEqual(2);
  expect(left, `${what} at ${view.width} px is not stuck to the edge`).toBeGreaterThan(4);
}

test('dialogs open in the middle of the screen: What\'s new, the command palette and a confirm dialog, at 1280 and 360 px', async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await setLanguage(page, 'en');
  await registerUser(page, { role: 'customer', name: 'E2E Dialog Customer (synthetic)', email: uniqueEmail('e2e.dialogs'), phone: '03000000042' });
  for (const size of WIDTHS) {
    await page.setViewportSize(size);

    await page.goto('/find');
    await page.getByRole('contentinfo').getByRole('button', { name: t('appx.whatsNew.title') }).click();
    const news = page.getByRole('dialog', { name: t('appx.whatsNew.title') });
    await expectCentred(page, news, "What's new");
    await page.keyboard.press('Escape');
    await expect(news).toBeHidden();

    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: t('appx.palette.label') });
    await expectCentred(page, palette, 'the command palette');
    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();

    await page.goto('/job-requests/new');
    await page.getByRole('textbox', { name: t('jobs.describe.label') }).fill('Kamre ki deewar mein darar hai');
    await page.getByRole('contentinfo').getByRole('link').first().click();
    const confirm = page.getByRole('alertdialog').or(page.getByRole('dialog', { name: t('editor.unsavedTitle') }));
    await expectCentred(page, confirm, 'the confirm dialog');
    // found in the 360 px screenshot: the two footer buttons shared one row and "Leave without saving" was cut off
    for (const button of await confirm.getByRole('button').all()) {
      const { scroll, client, label } = await button.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth, label: el.textContent }));
      expect(scroll, `"${label}" at ${size.width} px shows its whole label`).toBeLessThanOrEqual(client + 1);
    }
    await confirm.getByRole('button', { name: t('editor.stay') }).click();
    await expect(confirm).toBeHidden();
  }
  await context.close();
});
