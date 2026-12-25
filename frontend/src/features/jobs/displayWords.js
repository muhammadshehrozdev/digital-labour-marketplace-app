// Which of the classifier's words may be shown as a reason for its trade. PURE (unit tested in
// src/test/module6-words.test.jsx).
//
// The classifier (naive Bayes) reports the words of the person's text that pushed its decision most. Some of them
// are everyday filler words ("hai", "ho gayi", "please"), which look silly under "Suggested from your words".
// meaningfulWords(words) drops every word or phrase whose words are ALL on the short list (fillerWords.js). A phrase with one
// real word ("ka samaan") stays. When nothing stays, the screen shows no hint at all (no hint without a real reason).
//
// Rules for the list: everyday words only, never a trade, appliance, part or problem word (never "pankha", "nalka",
// "light", "kharab", "leak", "rang", "kamra"). A test checks that no term of the word lists (the taxonomy terms, the
// problem phrases and the kind-of-work words) is made of filler words only; that is why "theek" / "ٹھیک" are not here
// ("theek karna" and "ٹھیک" are repair words). The day and urgency words kal, aaj, abhi are here: they are filler as
// reasons for a TRADE. The word lists' own matched words are never filtered (there "kal" is the reason for tomorrow).
// More everyday words (how, ok, acha, ji, haan …), and "theek hai" / "ٹھیک ہے" ("it is fine") as
// WHOLE phrases only: "theek" alone stays a repair word.
// The list moved to the server (backend/config/fillerWords.js; the website keeps an exact copy,
// fillerWords.js). The same list now also gates the classifier on the server, so the hint only appears for a clear
// content word. "kaam" / "کام" left the list (a word that can name the job is never filler).

import { FILLER_PHRASES, FILLER_WORDS, isFillerFeature } from './fillerWords';

// The same light normalisation as the server's word matching (backend normalize.js): one Unicode form, lower case, no
// Arabic short vowels, and the Arabic letters that look like the Urdu ones as the Urdu letters.
const LETTER_VARIANTS = [[/ي/g, 'ی'], [/ى/g, 'ی'], [/ك/g, 'ک'], [/ه/g, 'ہ']];
export function normalizeWord(word) {
  let text = String(word ?? '').normalize('NFC').toLowerCase().replace(/[ً-ٰـ]/g, '').replace(/[​-‍﻿]/g, '');
  for (const [from, to] of LETTER_VARIANTS) text = text.replace(from, to);
  return text.replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

// The list itself is the server's (fillerWords.js, a checked copy)
export { FILLER_WORDS, FILLER_PHRASES };

// True when every word of the word or phrase is a filler word, or the whole phrase is a filler phrase (an empty text
// counts as filler).
export function isFillerOnly(phrase) {
  return isFillerFeature(normalizeWord(phrase));
}

// The words worth showing as reasons, in their order; the words themselves are not changed.
export const meaningfulWords = (words) => (Array.isArray(words) ? words.filter((w) => !isFillerOnly(w)) : []);
