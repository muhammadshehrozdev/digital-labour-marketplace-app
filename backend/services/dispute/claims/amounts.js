// Every amount of money in a person's own words (Module 9). PURE. The same for all methods.
// Module 6's findBudget looks for ONE budget next to a money word. In a complaint people say "3000 mein baat hui thi, sirf 1000 diye": no
// money word, two amounts. So here every whole number from 100 to 1,000,000 is money, unless the words around it say something else
// (feet, watt, "room 200", a year). A range ("2 ya 3 hazar") is no amount. Word lists: config/claimNumbers.js.
import {
  AMOUNT_LIMITS as LIMITS, CLAIM_NUMBERS, ENGLISH_ONES, ENGLISH_TENS, FRACTIONS, FRACTION_BEFORE, MEASURES, MONEY_MARKS, MULTIPLIERS, PLACES, RANGE_WORDS, TIME_WORDS,
} from '../../../config/claimNumbers.js';
import { normalizeText } from '../../skillExtractor/normalize.js';
import { readWords } from './words.js';

const set = (words) => new Set(words.map(normalizeText));
const map = (words) => new Map([...words].map(([w, n]) => [normalizeText(w), n]));
const [NUMBERS, PARTS, PARTS_BEFORE, TIMES] = [CLAIM_NUMBERS, FRACTIONS, FRACTION_BEFORE, MULTIPLIERS].map(map);
const [TENS, ONES, MARKS, MEASURE, TIME, PLACE, RANGE] = [ENGLISH_TENS, ENGLISH_ONES, MONEY_MARKS, MEASURES, TIME_WORDS, PLACES, RANGE_WORDS].map(set);
const THOUSAND = ['hazar', 'hazaar', 'ہزار'].map(normalizeText);

const joined = (w) => w?.before === '';
// the multiplier at position i; "k" only when it is joined to the digits, and "65 so" but not "1500 so I left"
const times = (words, i, value) => {
  const n = words[i] && words[i].number === null ? TIMES.get(words[i].text) : undefined;
  if (n === undefined || (words[i].text === 'k' && !joined(words[i])) || value >= (n === 100 ? 100 : 1000)) return null;
  return n;
};
// the number at position i, in digits or in words, not yet multiplied: { value, last, spoken }
function numberAt(words, i) {
  const w = words[i];
  if (!w) return null;
  if (w.number !== null) return { value: w.number, last: i, spoken: false };
  if (PARTS.has(w.text)) return { value: PARTS.get(w.text), last: i, spoken: true };
  if (PARTS_BEFORE.has(w.text)) {
    const n = numberAt(words, i + 1);
    if (n) return { value: n.value + PARTS_BEFORE.get(w.text), last: n.last, spoken: true };
    return times(words, i + 1, 1) ? { value: 1 + PARTS_BEFORE.get(w.text), last: i, spoken: true } : null; // "sawa hazar"
  }
  if (TENS.has(w.text) && ONES.has(words[i + 1]?.text)) return { value: NUMBERS.get(w.text) + NUMBERS.get(words[i + 1].text), last: i + 1, spoken: true };
  if (w.text === 'a' && times(words, i + 1, 1)) return { value: 1, last: i, spoken: true };
  return NUMBERS.has(w.text) ? { value: NUMBERS.get(w.text), last: i, spoken: true } : null;
}
// a whole expression at position i: "teen hazar paanch so", "2500", "12k"
function amountAt(words, i) {
  const n = numberAt(words, i);
  if (!n) return THOUSAND.includes(words[i]?.text) ? { value: 1000, last: i, sure: true } : null; // "ghante ka hazar"
  const by = times(words, n.last + 1, n.value);
  if (!by) return n.spoken ? null : { value: n.value, last: n.last, sure: false };
  const found = { value: n.value * by, last: n.last + 1, sure: true };
  const more = by >= 1000 && !/[^\s-]/.test(words[found.last + 1]?.before ?? '') ? amountAt(words, found.last + 1) : null;
  return more && more.value < by && (more.sure || more.value % 50 === 0) ? { ...found, value: found.value + more.value, last: more.last } : found;
}

const near = (a, b) => Math.max(a, b) / Math.min(a, b) <= 2.5;
export function readAmounts(raw) {
  const words = readWords(raw);
  const found = [];
  for (let i = 0; i < words.length; i += 1) {
    const a = amountAt(words, i);
    if (!a) continue;
    let [first, last] = [i, a.last];
    const [before, after] = [words[i - 1], words[last + 1]];
    const marked = MARKS.has(before?.text) || MARKS.has(after?.text) || /^\s*\/-/.test(raw.slice(words[last].end));
    // "do teen hazar", "2 ya 3 hazar": a smaller number stands directly before it, or before "or"
    const small = (j) => words[j] && !words[j].taken && numberAt(words, j)?.last === j && numberAt(words, j).value < 100 && (words[j].number === null ? NUMBERS.has(words[j].text) : true);
    const range = a.sure && (small(i - 1) || (RANGE.has(before?.text) && small(i - 2)));
    const place = PLACE.has(before?.text) || (before?.text.length === 1 && PLACE.has(words[i - 2]?.text)); // "room 200", "sector G 300"
    const year = !a.sure && !marked && a.value >= 1990 && a.value <= 2035 && a.value % 50 !== 0;
    const other = MEASURE.has(after?.text) || /^\s*%/.test(raw.slice(words[last].end)) || (TIME.has(after?.text) && a.value < LIMITS.TIMES_BELOW)
      || (!a.sure && !marked && (place || (joined(words[i]) && i > 0)));
    const value = Math.round(a.value * 1000) / 1000;
    const size = Number.isInteger(value) && (marked || a.sure ? value >= LIMITS.MARKED_MIN && value <= LIMITS.MAX : value >= LIMITS.BARE_MIN && value <= LIMITS.BARE_MAX);
    if (MARKS.has(before?.text) && !before.taken) first -= 1;
    if (MARKS.has(after?.text)) last += 1;
    if (a.sure || a.value >= 100) for (let j = first; j <= last; j += 1) words[j].taken = true;
    if (size && !other && !year && !range) found.push({ value, first, last, start: words[first].start, end: words[last].end });
    i = last;
  }
  // "2000 se 3000", "2000-3000", "6000 or 7000": both are only the ends of a range
  const drop = new Set();
  for (let k = 1; k < found.length; k += 1) {
    const [a, b] = [found[k - 1], found[k]];
    const between = b.first - a.last - 1;
    if (near(a.value, b.value) && ((between === 1 && RANGE.has(words[a.last + 1].text)) || (between === 0 && /^\s*[-–]\s*$/.test(words[b.first].before)))) { drop.add(a); drop.add(b); }
  }
  return found.filter((a) => !drop.has(a));
}
