// Module 9: finding the claims in a person's own words with word lists and rules (services/dispute/claims). PURE.
// The sentences here are our own examples, not taken from the evaluation's data.
import { describe, test, expect } from 'vitest';
import { findClaims } from '../../services/dispute/claims/find.js';
import { CLAIM_KINDS } from '../../config/claims.js';
import { CLAIM_SENTENCES } from '../helpers/claimSentences.js';

const found = (text, options = {}) => findClaims(text, { method: 'rules', ...options });
// { paid: 3000, came: true, cancelled: 'me' }: a short form of the claims
const short = (text, options) => Object.fromEntries(found(text, options).map((c) => [c.kind, c.amount ?? c.who ?? true]));

describe('one claim, three languages', () => {
  test.each([
    ['We agreed on 4000 for the whole job', { price: 4000 }],
    ['chaar hazar mein baat hui thi', { price: 4000 }],
    ['چار ہزار طے ہوئے تھے', { price: 4000 }],
    ['ab woh 6000 maang raha hai', { asked_more: 6000 }],
    ['He is asking for 6000 now', { asked_more: 6000 }],
    ['اب وہ چھ ہزار مانگ رہا ہے', { asked_more: 6000 }],
    ['pipe ke 700 alag se lagay', { extra_cost: 700 }],
    ['The extra pipe cost 700', { extra_cost: 700 }],
    ['پائپ کے سات سو الگ تھے', { extra_cost: 700 }],
    ['main ne 3500 de diye', { paid: 3500 }],
    ['I paid him 3500 in cash', { paid: 3500 }],
    ['مجھے ساڑھے تین ہزار مل گئے', { paid: 3500 }],
    ['mujhe 3500 nahi mile', { not_paid: 3500 }],
    ['He still owes me 3500', { not_paid: 3500 }],
    ['میرے ساڑھے تین ہزار ابھی باقی ہیں', { not_paid: 3500 }],
    ['main waqt pe pohanch gaya tha', { came: true }],
    ['I came to the house in the morning', { came: true }],
    ['میں صبح ان کے گھر آیا تھا', { came: true }],
    ['koi bhi nahi aya', { not_came: true }],
    ['The plumber never showed up', { not_came: true }],
    ['پلمبر آیا ہی نہیں', { not_came: true }],
    ['woh teen ghante dair se aya', { wrong_time: true }],
    ['He came three hours late', { wrong_time: true }],
    ['وہ بہت دیر سے آیا', { wrong_time: true }],
    ['sara kaam mukammal kar diya tha', { finished: true }],
    ['The work is finished', { finished: true }],
    ['سارا کام مکمل ہو گیا تھا', { finished: true }],
    ['kaam adhoora chhor gaya', { not_finished: true }],
    ['The work was left half done', { not_finished: true }],
    ['کام ادھورا چھوڑ گیا', { not_finished: true }],
    ['nalka abhi bhi tapak raha hai', { bad_quality: true }],
    ['The tap is still leaking', { bad_quality: true }],
    ['نلکا ابھی بھی ٹپک رہا ہے', { bad_quality: true }],
    ['us ne mera sheesha tor diya', { damage: true }],
    ['He broke my window', { damage: true }],
    ['اس نے میرا شیشہ توڑ دیا', { damage: true }],
    ['main ne khud booking cancel ki thi', { cancelled: 'me' }],
    ['He cancelled the booking himself', { cancelled: 'other' }],
    ['بکنگ منسوخ ہو گئی', { cancelled: true }],
    ['us ne mujhe gaaliyan di', { behaviour: true }],
    ['He shouted at me and threatened me', { behaviour: true }],
    ['اس نے مجھے گالیاں دیں', { behaviour: true }],
  ])('%s', (text, claims) => expect(short(text)).toEqual(claims));
});

describe('"not" decides between the two sides', () => {
  test.each([
    ['paise nahi diye', { not_paid: true }], ['paise diye hi nahi', { not_paid: true }], ['paise de diye', { paid: true }], ['He has not paid me', { not_paid: true }], ['پیسے ابھی تک نہیں دیے', { not_paid: true }],
    ['kaam poora nahi hua', { not_finished: true }], ['kaam complete nahi hai', { not_finished: true }], ['The job was never finished', { not_finished: true }], ['کام پورا نہیں کیا', { not_finished: true }],
    ['wo aya hi nahi', { not_came: true }], ['He did not come', { not_came: true }], ["He didn't come", { not_came: true }], ['وہ نہیں آیا', { not_came: true }],
    // "not" belongs to its own verb
    ['paise le liye aur kaam poora nahi kiya', { paid: true, not_finished: true }],
    ['I came but the work was not finished', { came: true, not_finished: true }],
    ['5000 mile hain, 2000 nahi mile', { paid: 5000, not_paid: 2000 }],
  ])('%s', (text, claims) => expect(short(text)).toEqual(claims));

  test('a denial without a contrary is no claim', () => {
    for (const text of ['main ne kuch nahi tora', 'I did not break anything', 'main ne koi badtameezi nahi ki', 'میں نے کوئی گالی نہیں دی', 'I was not rude to anybody', 'main ne booking cancel nahi ki']) expect(short(text), text).toEqual({});
  });
});

describe('what is not a claim', () => {
  test.each([
    'I want this to be solved quickly', 'jab tak theek nahi karega main paise nahi dunga', 'app chalana mushkil hai', 'aap log dekh lein', 'مجھے انصاف چاہیے',
    'main 10 saal se yeh kaam kar raha hoon', 'I live on the second floor', '',
  ])('%s', (text) => expect(short(text)).toEqual({}));
  test('what the other person says is not a claim of the speaker', () => {
    expect(short('wo kehta hai ke main aya hi nahi, main wahan gaya tha')).toEqual({ came: true });
    expect(short('He says that I did not come, but I was there')).toEqual({ came: true });
  });
  test('a late worker came, but only "late" is said', () => expect(short('he arrived two hours late')).toEqual({ wrong_time: true }));
});

describe('amounts', () => {
  test('each amount goes to the claim whose words are nearest', () => {
    expect(short('6500 tay thay, 5000 mile, 1500 baqi hain')).toEqual({ price: 6500, paid: 5000, not_paid: 1500 });
    expect(short('We agreed on 9000, I paid 9000 and now he wants 12000')).toEqual({ price: 9000, paid: 9000, asked_more: 12000 });
    expect(short('طے آٹھ ہزار ہوئے تھے، چھ ہزار ملے')).toEqual({ price: 8000, paid: 6000 });
  });
  test('one number for two claims, only when the text has one number', () => {
    expect(short('3000 was agreed and I paid it')).toEqual({ price: 3000, paid: 3000 });
  });
  test('no number, a range or a number that is not money: null', () => {
    expect(found('paise nahi mile')).toMatchObject([{ kind: 'not_paid', amount: null }]);
    expect(found('do teen hazar zyada maang raha hai')).toMatchObject([{ kind: 'asked_more', amount: null }]);
    expect(found('room 200 ke paise nahi mile')).toMatchObject([{ kind: 'not_paid', amount: null }]);
  });
  test('only money claims have an amount', () => {
    for (const c of found('He broke my 5000 rupee lamp and shouted at me')) expect(c.amount).toBe(null);
  });
});

describe('the card', () => {
  test('is always a claim, with what the words say about it', () => {
    expect(found('', { card: 'damage' })).toEqual([{ kind: 'damage', amount: null, who: null, words: [], source: 'card' }]);
    expect(found('mujhe 3500 nahi mile', { card: 'not_paid' })).toMatchObject([{ kind: 'not_paid', amount: 3500, source: 'card' }]);
    expect(short('meri baat suno 3500 ka masla hai', { card: 'not_paid' })).toEqual({ not_paid: 3500 }); // the only amount of the text
    expect(short('main ne cancel kiya', { card: 'cancelled' })).toEqual({ cancelled: 'me' });
  });
  test('its contrary is not added, except for money (a part was paid, the rest was not)', () => {
    expect(short('kaam complete nahi hua', { card: 'finished' })).toEqual({ finished: true });
    expect(short('5000 mile hain, 2000 nahi mile', { card: 'not_paid' })).toEqual({ not_paid: 2000, paid: 5000 });
  });
  test('method "card" reads nothing; the card comes first, the others in the order of the list', () => {
    expect(found('mujhe 3500 nahi mile', { card: 'price', method: 'card' })).toEqual([{ kind: 'price', amount: null, who: null, words: [], source: 'card' }]);
    expect(found('mujhe 3500 nahi mile', { method: 'card' })).toEqual([]);
    const kinds = found('us ne gaali di, sheesha tor diya, paise nahi diye', { card: 'behaviour' }).map((c) => c.kind);
    expect(kinds[0]).toBe('behaviour');
    expect(kinds.slice(1)).toEqual(CLAIM_KINDS.filter((k) => kinds.slice(1).includes(k)));
  });
});

test('the words that were found are in the text, so they can be marked', () => {
  for (const text of ['Main ne Rs 2,500 DE DIYE!', 'اس نے میرا شیشہ توڑ دیا۔', "He didn't come."]) {
    const claims = found(text);
    expect(claims.length, text).toBeGreaterThan(0);
    for (const c of claims) { expect(c.words.length).toBeGreaterThan(0); for (const w of c.words) expect(text).toContain(w); }
  }
});

test('whole words only, never a part of a word', () => {
  for (const text of ['toronto', 'latecomers association', 'gaalichay', 'camera', 'unpaidish']) expect(short(text), text).toEqual({});
});

test('500 characters are read quickly, whatever they are', () => {
  const start = performance.now();
  for (const word of ['nahi ', 'paise ', '3000 ', 'aya ', 'late ', 'نہیں ', 'a']) found(word.repeat(500).slice(0, 500));
  expect(performance.now() - start).toBeLessThan(1500);
});

test(`${CLAIM_SENTENCES.length} sentences of our own in three languages`, () => {
  const wrong = CLAIM_SENTENCES.flatMap(([want, text]) => {
    const got = found(text).map((c) => [c.kind, c.amount ?? c.who].filter(Boolean).join(':')).sort().join(' ') || '-';
    return got === want.split(' ').sort().join(' ') ? [] : [`${text}: ${got}`];
  });
  expect(wrong).toEqual([]);
});
