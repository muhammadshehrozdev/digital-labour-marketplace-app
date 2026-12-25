// Design v3: the illustration system, the bento landing page, the 404 page.
import { describe, test, expect } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { SceneArt, TradeArt, SCENE_IDS, TRADE_ART_IDS } from '../components/illustrations';
import { DataTable, EmptyState, TextField } from '../components/ui';
import { destinationsFor, searchDestinations } from '../features/navigation/destinations';
import { mockApi, me, TAXONOMY } from './mockApi';
import { renderAt } from './renderApp';

describe('illustration system', () => {
  test('one drawing per trade category of the taxonomy, each different', () => {
    const drawings = TRADE_ART_IDS.map((id) => render(<TradeArt category={id} />).container.querySelector('svg'));
    expect(new Set(drawings.map((svg) => svg.innerHTML)).size).toBe(TRADE_ART_IDS.length);
    for (const svg of drawings) {
      expect(svg).toHaveAttribute('viewBox', '0 0 96 96'); // one grid
      expect(svg).toHaveAttribute('aria-hidden', 'true'); // decorative: the trade name is written next to it
    }
  });

  test('every trade category the API sends has its own drawing (test taxonomy)', () => {
    for (const category of TAXONOMY.categories) expect(TRADE_ART_IDS).toContain(category.id);
  });

  test('an unknown category falls back to the toolbox instead of an empty box', () => {
    const { container } = render(<TradeArt category="future_trade" />);
    expect(container.querySelector('svg')).toHaveAttribute('data-art', 'home_maintenance');
  });

  test('every scene draws something different; an unknown scene draws nothing', () => {
    const scenes = SCENE_IDS.map((id) => render(<SceneArt name={id} />).container.querySelector('svg'));
    expect(scenes.every(Boolean)).toBe(true);
    expect(new Set(scenes.map((svg) => svg.innerHTML)).size).toBe(SCENE_IDS.length);
    expect(render(<SceneArt name="nope" />).container.querySelector('svg')).toBeNull();
  });

  test('colours come only from theme tokens (so drawings work in light and dark mode)', () => {
    const html = [...TRADE_ART_IDS.map((id) => render(<TradeArt category={id} />).container.innerHTML), ...SCENE_IDS.map((id) => render(<SceneArt name={id} />).container.innerHTML)].join('');
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
    expect(html).not.toMatch(/rgb\(|oklch\(/);
  });

  test('a drawing with a title is exposed as an image with that name', () => {
    render(<SceneArt name="offline" title="You are offline" />);
    expect(screen.getByRole('img', { name: 'You are offline' })).toBeInTheDocument();
  });

  test('EmptyState shows a scene, a title, a description and an action', () => {
    const { container } = render(<EmptyState art="empty-search" title="No workers found" description="Try another trade." action={<button type="button">Clear filters</button>} />);
    expect(container.querySelector('svg[data-scene="empty-search"]')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'No workers found' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
  });
});

describe('text field adornments', () => {
  test('a prefix such as "Rs" is decorative; the label still names the field', () => {
    render(<TextField label="Rate per day" prefix="Rs" suffix="/day" value="" onChange={() => {}} />);
    const input = screen.getByLabelText('Rate per day');
    expect(input).toBeInTheDocument();
    expect(screen.getByText('Rs')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('/day')).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('landing page v3', () => {
  test('six "how it works" tiles, four trust cards, and one illustrated card per trade', async () => {
    mockApi({});
    const { container } = renderAt('/');
    expect(await screen.findByRole('heading', { level: 2, name: 'How it works' })).toBeInTheDocument();
    for (const title of ['Create your profile', 'Describe your skills', 'Add proof and get checked', 'Search by trade', 'Compare profiles', 'Choose with trust']) {
      expect(screen.getByRole('heading', { level: 3, name: title })).toBeInTheDocument();
    }
    for (const title of ['Identity checked by a person', 'Skills with proof', 'Every decision is recorded', 'Phone and CNIC stay private']) {
      expect(screen.getByRole('heading', { level: 3, name: title })).toBeInTheDocument();
    }
    const trades = await screen.findAllByRole('link', { name: /skills?\s*· Find a worker$/ });
    expect(trades).toHaveLength(TAXONOMY.categories.length);
    for (const link of trades) expect(link.querySelector('svg[data-art]')).not.toBeNull();
    // the explanation of the two skill badges uses the product's real status words
    expect(screen.getByText('An admin approved a photo as proof of this skill.')).toBeInTheDocument();
    expect(screen.getByText('The worker says so. No proof has been checked yet.')).toBeInTheDocument();
    // vignettes are decorative and never contain invented people, numbers or reviews
    for (const vignette of container.querySelectorAll('[aria-hidden="true"]')) expect(vignette.textContent).not.toMatch(/\d{2,}|★|rating|customer review|testimonial/i);
  });

  test('the example sentence marks the words the rule-based extractor would match', async () => {
    mockApi({});
    renderAt('/');
    const example = await screen.findByText('Example');
    const sentence = example.parentElement.querySelector('p');
    expect([...sentence.querySelectorAll('strong')].map((s) => s.textContent)).toEqual(['house wiring', 'solar panels']);
  });
});

describe('destinations and the page-not-found search', () => {
  const t = (key) => ({ 'nav.home': 'Home page', 'header.login': 'Log in', 'nav.myProfile': 'My profile', 'nav.dashboard': 'Dashboard' })[key] ?? key;

  test('destinations depend on the role; a visitor never gets an admin link', () => {
    const visitor = destinationsFor(undefined).map((d) => d.to);
    expect(visitor).toContain('/login');
    expect(visitor.some((to) => to.startsWith('/admin'))).toBe(false);
    expect(destinationsFor('customer').map((d) => d.to)).toContain('/find');
    expect(destinationsFor('worker').some((d) => d.to.startsWith('/admin'))).toBe(false);
    expect(destinationsFor('admin').map((d) => d.to)).toContain('/admin/users');
  });

  test('search matches every typed word, in any letter case', () => {
    const list = destinationsFor('worker');
    expect(searchDestinations(list, 'PROFILE my', t).map((d) => d.id)).toEqual(['profile']);
    expect(searchDestinations(list, '', t)).toHaveLength(list.length);
    expect(searchDestinations(list, 'zzz', t)).toEqual([]);
  });

  test('404: drawing, warm text, a search box that filters the links, and a way home', async () => {
    mockApi({});
    const user = userEvent.setup();
    const { container } = renderAt('/no-such-page');
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    expect(container.querySelector('svg[data-scene="not-found"]')).not.toBeNull();
    const list = screen.getByRole('list', { name: 'Pages you can open' });
    expect(within(list).getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login');
    await user.type(screen.getByRole('searchbox', { name: 'Where do you want to go?' }), 'home');
    expect(within(list).getAllByRole('link')).toHaveLength(1);
    await user.type(screen.getByRole('searchbox'), 'zzz');
    expect(within(list).getByText('No page with that name. Try another word.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the home page' })).toHaveAttribute('href', '/');
  });

  test('404 for a logged-in worker offers the worker pages and goes "home" to the dashboard', async () => {
    mockApi({ 'GET /auth/me': me('worker') });
    renderAt('/no-such-page');
    const list = await screen.findByRole('list', { name: 'Pages you can open' });
    expect(within(list).getByRole('link', { name: 'My profile' })).toHaveAttribute('href', '/worker/profile');
    expect(screen.getByRole('link', { name: 'Go to the home page' })).toHaveAttribute('href', '/worker');
  });
});

// Critique v2 (screen 11): the step heading is focused by code after each step change; the global focus
// halo made it look like a text box. jsdom does not apply CSS, so the rule itself is checked.
describe('onboarding step heading focus', () => {
  test('the code-focused heading has neither an outline nor the focus halo', () => {
    const css = readFileSync('src/pages/onboarding/Onboarding.module.css', 'utf8');
    const rule = css.match(/\.head h1:focus\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toMatch(/outline:\s*none/);
    expect(rule).toMatch(/box-shadow:\s*none/);
  });
});

// Screenshot review: names broke into one word per line, and the evidence table hid its last
// column at 1280 px. Columns can now keep a minimum width and show the worker ID under the name.
describe('admin tables: minimum width and a second line', () => {
  const columns = [
    { key: 'name', header: 'Worker', minWidth: '11rem', render: (r) => r.name, sub: (r) => r.id },
    { key: 'city', header: 'City', sub: () => null },
  ];
  const rows = [{ id: 'DLM-2026-000042', name: 'Rashid Mehmood', city: 'Rawalpindi' }];

  test('the second line is outside the row button, so the button keeps a short name', async () => {
    const opened = [];
    render(<DataTable columns={columns} rows={rows} rowKey={(r) => r.id} onRowClick={(r) => opened.push(r.id)} />);
    const button = screen.getByRole('button', { name: 'Rashid Mehmood' });
    expect(button.closest('td')).toHaveTextContent('DLM-2026-000042');
    expect(button).not.toHaveTextContent('DLM-2026-000042');
    await userEvent.setup().click(button);
    expect(opened).toEqual(['DLM-2026-000042']);
  });

  test('minWidth is set on the header and the cells; an empty second line is not drawn', () => {
    const { container } = render(<DataTable columns={columns} rows={rows} rowKey={(r) => r.id} />);
    expect(screen.getByRole('columnheader', { name: 'Worker' }).style.minInlineSize).toBe('11rem');
    expect(screen.getByRole('cell', { name: /Rashid Mehmood/ }).style.minInlineSize).toBe('11rem');
    expect(within(screen.getByRole('cell', { name: 'Rawalpindi' })).queryAllByText(/./).length).toBeLessThanOrEqual(1);
    expect(container.querySelectorAll('td span').length).toBe(1);
  });
});

// Bug found in the phone screenshots: a screen-reader-only label (position: absolute) inside the
// compare table escaped its sideways-scrolling box and made the whole page 464 px wide at 360 px.
describe('sideways-scrolling boxes keep everything inside', () => {
  test('every rule with overflow-x: auto also sets position: relative', async () => {
    const { readdirSync, statSync } = await import('node:fs');
    const files = [];
    const walk = (dir) => readdirSync(dir).forEach((f) => { const p = `${dir}/${f}`; if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.css')) files.push(p); });
    walk('src');
    const missing = [];
    for (const file of files) {
      for (const [, selector, body] of readFileSync(file, 'utf8').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (/overflow-x:\s*auto/.test(body) && !/position:\s*(relative|absolute|fixed|sticky)/.test(body)) missing.push(`${file} ${selector.trim()}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

// Critique v2 screen 12: on phones the toasts covered the sticky Back / Continue bar.
describe('toast placement', () => {
  test('phones: under the header; wider screens: bottom corner', () => {
    const css = readFileSync('src/components/ui/Toast.module.css', 'utf8');
    const region = css.match(/\.region \{([\s\S]*?)\n\}/)[1];
    expect(region).toMatch(/inset-block-start:\s*calc\(var\(--header-height\)/);
    expect(region).toMatch(/@media \(min-width: 640px\)\s*\{[^}]*inset-block:\s*auto var\(--space-6\)/);
  });
});

// Critique v2 screen 10: next to a field with a hint, a select grew to 60 px (the other controls are 48 px).
describe('form controls keep one height', () => {
  test('a field never stretches its control to fill a taller row', () => {
    const css = readFileSync('src/components/ui/Field.module.css', 'utf8');
    expect(css.match(/\.field \{([^}]*)\}/)[1]).toMatch(/align-content:\s*start/);
  });
});

// Found by the final e2e axe run: with the new minimum column widths the audit table scrolls sideways at
// 1280 px, and a scroll box with nothing focusable inside cannot be scrolled with the keyboard.
describe('a table wider than its box', () => {
  test('becomes a focusable region named by its caption; a table that fits stays out of the tab order', () => {
    const observers = [];
    const original = window.ResizeObserver;
    window.ResizeObserver = class { constructor(cb) { observers.push(cb); } observe() {} disconnect() {} };
    try {
      const columns = [{ key: 'name', header: 'Name' }];
      const { container } = render(<DataTable caption="Audit entries" columns={columns} rows={[{ id: 1, name: 'A' }]} rowKey={(r) => r.id} />);
      const box = container.firstChild;
      Object.defineProperty(box, 'clientWidth', { configurable: true, value: 600 });
      Object.defineProperty(box, 'scrollWidth', { configurable: true, value: 600 });
      act(() => observers.forEach((cb) => cb([])));
      expect(box).not.toHaveAttribute('tabindex');
      Object.defineProperty(box, 'scrollWidth', { configurable: true, value: 900 });
      act(() => observers.forEach((cb) => cb([])));
      expect(screen.getByRole('region', { name: 'Audit entries' })).toHaveAttribute('tabindex', '0');
    } finally {
      window.ResizeObserver = original;
    }
  });
});
