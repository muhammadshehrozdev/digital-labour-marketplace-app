// One filler list for the server and the website, and the new method's name.
// The website's build does not import backend files (Vercel builds the folder `frontend`), so the website keeps an
// exact COPY of backend/config/fillerWords.js; this test fails as soon as the two differ.
import { describe, test, expect } from 'vitest';
import * as server from '../../../backend/config/fillerWords.js';
import { METHODS, METHOD_NAMES } from '../../../backend/config/jobAnalyzer.js';
import * as copy from '../features/jobs/fillerWords';
import { FILLER_PHRASES, FILLER_WORDS, isFillerOnly, meaningfulWords } from '../features/jobs/displayWords';
import { howKey, methodLine } from '../features/jobs/jobText';
import { lookup } from '../i18n/translate';
import en from '../i18n/dictionaries/en';
import ur from '../i18n/dictionaries/ur';
import urLatn from '../i18n/dictionaries/ur-Latn';

const DICTS = { en, ur, 'ur-Latn': urLatn };

describe('one filler list for the server and the website', () => {
  test('the website\'s copy equals the server\'s list: version, words, phrases', () => {
    expect(copy.FILLER_WORDS_VERSION).toBe(server.FILLER_WORDS_VERSION);
    expect([...copy.FILLER_WORDS].sort()).toEqual([...server.FILLER_WORDS].sort());
    expect([...copy.FILLER_PHRASES].sort()).toEqual([...server.FILLER_PHRASES].sort());
    for (const f of ['ke liye', 'theek hai', 'theek', 'ka kaam', 'kya haal', 'nalka']) expect(copy.isFillerFeature(f), f).toBe(server.isFillerFeature(f));
  });

  test('the hint\'s word filter uses that list', () => {
    expect(FILLER_WORDS).toBe(copy.FILLER_WORDS);
    expect(FILLER_PHRASES).toBe(copy.FILLER_PHRASES);
  });

  test('"kaam" and "کام" are no longer filler words (the server\'s list never holds a word that can name the job)', () => {
    expect(isFillerOnly('kaam')).toBe(false);
    expect(isFillerOnly('کام')).toBe(false);
    expect(meaningfulWords(['ka kaam', 'kaam', 'liye', 'ke liye', 'sakte', 'wala'])).toEqual(['ka kaam', 'kaam']);
  });
});

describe('the method hybrid_gated has a name in every language (the admin pages show any live method)', () => {
  test.each(Object.keys(DICTS))('%s: every method of the server has its name', (lang) => {
    for (const m of METHODS) expect(typeof lookup(DICTS[lang], `jobs.method.${m}`), `${lang} ${m}`).toBe('string');
  });

  test('English uses the server\'s plain name; the method line names it', () => {
    expect(lookup(en, 'jobs.method.hybrid_gated')).toBe(METHOD_NAMES.hybrid_gated);
    const t = (key, values = {}) => String(lookup(en, key)).replace(/\{(\w+)\}/g, (_, k) => values[k]);
    const line = methodLine(t, { method: 'hybrid_gated', methodName: METHOD_NAMES.hybrid_gated, versions: { analyzer: 'job-rules-1', phrases: '2026-11-24-v4', model: 'a6f9922d0660' } }, 'synthetic_benchmark');
    expect(line).toContain('the text has clear words for that trade');
  });
});

describe('the customer texts say a trade is suggested only for clear words (three languages, no numbers)', () => {
  const CLEAR = { en: 'clear words', ur: 'واضح الفاظ', 'ur-Latn': 'wazeh alfaaz' };
  const texts = (d) => [lookup(d, 'jobs.describe.howGated'), lookup(d, 'jobs.guides.describeJob.steps').split('|')[1]];

  test.each(Object.keys(DICTS))('%s: "How does this work?" (gated) and step 2 of the guide', (lang) => {
    for (const text of texts(DICTS[lang])) {
      expect(text).toContain(CLEAR[lang]);
      expect(text).not.toMatch(/smart|ذہین/i);
      expect(text).not.toMatch(/[0-9۰-۹٠-٩%]/);
    }
    expect(lookup(DICTS[lang], 'jobs.guides.describeJob.steps').split('|')).toHaveLength(5);
  });

  test('the method decides the sentence: the gated hybrid, the plain hybrid (older servers), the rules', () => {
    expect(howKey('hybrid_gated')).toBe('jobs.describe.howGated');
    expect(howKey('hybrid')).toBe('jobs.describe.howHybrid');
    expect(howKey('rules')).toBe('jobs.describe.how');
    expect(howKey(undefined)).toBe('jobs.describe.how');
  });
});
