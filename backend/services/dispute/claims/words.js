// The words of a statement with their place in the text (Module 9). PURE.
// Every word is compared in Module 2's form (normalizeText: lower case, Western digits, one form of each Urdu letter). The place is
// kept, so that the words that were found can be marked in the person's own text.
import { normalizeText, toWesternDigits } from '../../skillExtractor/normalize.js';

// a number with its separators ("8,000", "1,50,000", "1.5"), or a word (letters, their marks, and the joiners inside Urdu words)
const TOKEN = /(\d{1,3}(?:[,٬]\d{3})+(?![\d])|\d{1,3}(?:[,٬]\d{2})+[,٬]\d{3}(?![\d])|\d+(?:[.٫]\d+)?)|([\p{L}\p{M}\u200b-\u200d]+)/gu;
const NOT_JOINED = /n['’`]t(?![\p{L}])/gu; // "didn't" -> "did" + "not", with the same length

// -> [{ text, start, end, number (or null), before }]: `before` = what stands between this word and the one before
export function readWords(raw) {
  if (typeof raw !== 'string') return [];
  const text = toWesternDigits(raw).replace(NOT_JOINED, (m) => ` ${m[0]}t`);
  const words = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const start = m.index;
    const end = start + m[0].length;
    const word = m[1] === undefined ? normalizeText(m[2]) : m[1];
    if (!word) continue;
    words.push({ text: word, start, end, number: m[1] === undefined ? null : Number(m[1].replace(/[,٬]/g, '').replace('٫', '.')), before: text.slice(last, start) });
    last = end;
  }
  return words;
}
