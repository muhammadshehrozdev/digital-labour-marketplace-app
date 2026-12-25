// Every dialog opens in the middle of the screen again. The global reset `* { margin: 0; }` in
// styles/base.css removed the browser's own `margin: auto` of a modal <dialog>, so dialogs stuck to the top-left
// corner. base.css gives `dialog` its auto margin back, with an ELEMENT selector (specificity 0,0,1): a drawer's own
// class (.drawer, 0,1,0) still wins, so drawers stay at the side (or the bottom on phones). The real-browser check
// (both widths, What's new, the command palette and a confirm dialog) is e2e/dialogs.e2e.js.
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = (file) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const BASE = css('../styles/base.css');
const DIALOG = css('../components/ui/Dialog.module.css');

describe('dialogs in the middle of the screen', () => {
  test('base.css gives <dialog> its auto margin back, after the global margin reset', () => {
    const reset = BASE.indexOf('* { margin: 0; }');
    const rule = BASE.search(/(^|\n)\s*dialog\s*\{\s*margin:\s*auto;?\s*\}/);
    expect(reset).toBeGreaterThanOrEqual(0);
    expect(rule, 'a rule "dialog { margin: auto; }"').toBeGreaterThan(reset);
  });

  test('the rule is a plain element selector, so the drawer keeps its own margins', () => {
    // a :modal or [open] selector would outrank the .drawer class and pull drawers into the middle
    expect(BASE).not.toMatch(/dialog(:modal|\[open\])[^{]*\{[^}]*margin/);
    expect(DIALOG).toMatch(/\.drawer\s*\{[^}]*margin-inline:\s*auto 0;/);
  });
});
