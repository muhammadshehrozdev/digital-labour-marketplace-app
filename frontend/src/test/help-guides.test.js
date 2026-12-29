// Every guide of the Help centre has a title and its steps in all three languages (three guides showed their key instead).
import { describe, expect, test } from 'vitest';
import { GROUPS, DEFAULT_BASE } from '../pages/public/helpGuides';
import en from '../i18n/dictionaries/en';
import ur from '../i18n/dictionaries/ur';
import urLatn from '../i18n/dictionaries/ur-Latn';
import { createTranslator } from '../i18n/translate';

const LANGUAGES = Object.entries({ en, ur, 'ur-Latn': urLatn });
const guides = GROUPS.flatMap((g) => g.guides.map(([id, , base = DEFAULT_BASE]) => `${base}.${id}`));

describe('the guides of the Help centre', () => {
  test('the list holds the guides of all modules', () => {
    expect(guides.length).toBeGreaterThanOrEqual(20);
    expect(new Set(guides).size).toBe(guides.length);
  });
  test.each(LANGUAGES)('%s: every guide has a title and at least two steps, as texts and not as keys', (lang, dict) => {
    const t = createTranslator(lang, dict); // no English behind it: a missing text is a key
    const wrong = guides.filter((guide) => {
      const [title, steps] = [t(`${guide}.title`), t(`${guide}.steps`)];
      return title === `${guide}.title` || steps === `${guide}.steps` || steps.split('|').filter((s) => s.trim()).length < 2;
    });
    expect(wrong).toEqual([]);
  });
  test.each(LANGUAGES)('%s: no list anywhere in the dictionary, because t() can only give back a text', (_lang, dict) => {
    const lists = [];
    const look = (value, path) => { if (Array.isArray(value)) lists.push(path); else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) look(v, path ? `${path}.${k}` : k); };
    look(dict, '');
    expect(lists).toEqual([]);
  });
});
