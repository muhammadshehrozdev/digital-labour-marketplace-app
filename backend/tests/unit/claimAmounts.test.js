// Module 9: every amount of money in a person's own words, in three languages (services/dispute/claims/amounts.js). PURE.
import { describe, test, expect } from 'vitest';
import { readAmounts } from '../../services/dispute/claims/amounts.js';
import { findBudget } from '../../services/jobAnalyzer/budget.js';

const values = (text) => readAmounts(text).map((a) => a.value);

describe('one amount', () => {
  test.each([
    // digits, with and without a money word
    ['I paid 2500', 2500], ['Rs 2,500 was agreed', 2500], ['2500/- diye', 2500], ['mujhe 1000 mile', 1000], ['total 1,50,000 hua', 150000],
    ['۲۵۰۰ روپے دیے', 2500], ['٣٠٠٠ ملے', 3000], ['12k transfer kiya', 12000], ['1.5k extra', 1500], ['mene 2 hazar diye', 2000],
    ['5 hazaar tay thay', 5000], ['3 thousand he wants', 3000], ['45 so de chuka', 4500],
    // Roman Urdu number words
    ['teen hazar tay thay', 3000], ['derh hazar baqi', 1500], ['dhai hazar', 2500], ['pachees so mein baat hui', 2500], ['sola so', 1600], ['sadhe teen hazar diye', 3500],
    ['paanch hazar paanch so', 5500], ['aik lakh', 100000], ['baees hazar', 22000], ['bara so mile', 1200], ['nau so zyada', 900],
    // Urdu number words
    ['پندرہ ہزار طے ہوئے', 15000], ['ڈیڑھ ہزار باقی', 1500], ['اٹھائیس سو دیہاڑی', 2800], ['ساڑھے چار ہزار دیے', 4500], ['تین ہزار پانچ سو', 3500], ['آٹھ سو روپے', 800], ['ایک لاکھ', 100000],
    // English number words
    ['fifteen thousand was agreed', 15000], ['twenty two thousand', 22000], ['two thousand five hundred', 2500], ['six hundred rupees', 600], ['twenty-five hundred', 2500],
    // a price per hour or per day
    ['500 per hour', 500], ['800 ghanta tay tha', 800], ['۵۰۰ گھنٹہ', 500], ['2000 a day', 2000], ['250 hourly', 250],
  ])('%s', (text, value) => expect(values(text)).toEqual([value]));
});

test('several amounts, in the order of the text', () => {
  expect(values('6500 tay, 5000 mile, 1500 baqi')).toEqual([6500, 5000, 1500]);
  expect(values('گیارہ ہزار طے تھے پانچ ہزار دیے')).toEqual([11000, 5000]);
  expect(values('I paid 1800 first and eight hundred later')).toEqual([1800, 800]);
});

describe('numbers that are not money', () => {
  test.each([
    'room 200 mein kaam tha', 'flat 304', 'house no 125', 'makan number 210', 'Nokia 3310 toot gaya', '120 feet pipe', '100 watt ka bulb', '220 volt', '150 gaz ka plot', '100 percent complete', '100% done',
    '5 June ko aya', '3 baje aya', '10 din ho gaye', '2 kamre baqi hain', 'main 25 saal se kaam karta hoon', '120 dafa phone kiya', '45 degree garmi', '200 log aaye thay', 'in 2027', 'سال 2026 میں', 'دو گھنٹے دیر سے آیا',
    'تین کمرے', 'one day late', 'he came at 1 in the night', 'only one', 'do din baad', '03 baje', 'sector G 300', 'app version 1200', '۲۰۰ فٹ پائپ', '1500 square feet',
  ])('%s', (text) => expect(values(text)).toEqual([]));
  test.each(['', '   ', null, undefined, 42])('%s: nothing', (text) => expect(readAmounts(text)).toEqual([]));
  test('too small, too big, not whole', () => {
    for (const text of ['Rs 0', '99 mile', '1234567890', '20 crore', '150.75 diye']) expect(values(text), text).toEqual([]);
  });
});

test('a range is no amount', () => {
  for (const text of ['6000 or 7000 extra', 'do teen hazar mange', 'دو تین ہزار اوپر', '2000 se 3000', '2000-3000', 'two or three thousand', '2 ya 3 hazar', 'پانچ یا چھ ہزار']) expect(values(text), text).toEqual([]);
  expect(values('2000 diye 3000 baqi')).toEqual([2000, 3000]); // two numbers are not yet a range
  expect(values('3000 aur 500')).toEqual([3000, 500]);
});

test('the place of an amount in the text, with its money words', () => {
  const text = 'Main ne Rs 2,500 diye';
  const [a] = readAmounts(text);
  expect(text.slice(a.start, a.end)).toBe('Rs 2,500');
  const urdu = 'میں نے ڈیڑھ ہزار روپے دیے';
  const [b] = readAmounts(urdu);
  expect(urdu.slice(b.start, b.end)).toBe('ڈیڑھ ہزار روپے');
});

test('Module 6 is not changed: findBudget still wants a money word', () => {
  expect(findBudget('3000 mein baat hui thi').suggested).toBe(null);
  expect(findBudget('budget 3000').suggested).toEqual({ amount: 3000, unit: 'job' });
});
