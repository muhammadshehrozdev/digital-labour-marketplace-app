// Finding the claims with word lists and rules (Module 9). PURE. No learning; the lists are in config/claimPhrases.js.
//  1. The text becomes words with their place; an amount of money becomes one word (amounts.js).
//  2. Every "not" is given to the word it belongs to (attachNots).
//  3. The word sequences of each claim are looked for. With a "not" on one of its words a claim becomes its contrary (diye / nahi diye);
//     a claim without a contrary is dropped ("main ne kuch nahi tora").
//  4. What the speaker only repeats from the other person is left out ("wo kehta hai ke main nahi aya").
//  5. Each amount goes to the money claim whose words are nearest.
import { CLAIM_NUMBERS } from '../../../config/claimNumbers.js';
import { CLASSES, ONLY_NOT, PAIRS, PATTERNS, WHO, WHO_BEHIND } from '../../../config/claimPhrases.js';
import { CLAIMS, CLAIM_KINDS, MONEY_CLAIMS } from '../../../config/claims.js';
import { normalizeText } from '../../skillExtractor/normalize.js';
import { readAmounts } from './amounts.js';
import { readWords } from './words.js';

const LATIN = /^[a-z]/;
// One form for the usual spellings of a Roman Urdu word: aaya = aya, vasool = wasool, pohnchay = pohnche. The same for text and lists.
export function wordKey(word) {
  const w = normalizeText(word);
  if (!LATIN.test(w) || w.length < 3) return w;
  const k = w.replace(/(.)\1+/g, '$1').replace(/v/g, 'w').replace(/q/g, 'k');
  return k.length >= 5 ? k.replace(/[ae]y$/, 'e') : k;
}
// one typing mistake: a letter too many, missing, wrong, or two letters changed places; the first letter must be right
export function oneMistake(a, b) {
  if (a === b) return true;
  if (a[0] !== b[0] || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  let [x, y] = [a.length - 1, b.length - 1];
  while (x >= i && y >= i && a[x] === b[y]) { x -= 1; y -= 1; }
  if (x - i <= 0 && y - i <= 0) return true;
  return x === i + 1 && y === i + 1 && a[i] === b[i + 1] && a[i + 1] === b[i];
}

// ---- the lists, made ready once ----
const listOf = (entries) => {
  const exact = new Set(); const keys = new Set(); const loose = [];
  for (const e of entries) {
    if (e.startsWith('=')) { exact.add(normalizeText(e.slice(1))); continue; }
    keys.add(wordKey(e.replace('*', '')));
    if (e.endsWith('*')) loose.push(normalizeText(e.slice(0, -1)));
  }
  return { exact, keys, loose };
};
const inList = (l, w) => l.keys.has(w.key) || l.exact.has(w.text) || (l.loose.length > 0 && w.text.length >= 6 && l.loose.some((x) => oneMistake(w.text, x)));
const CLASS = Object.fromEntries(Object.entries(CLASSES).map(([name, list]) => [name, listOf(list)]));
const isA = (name, w) => Boolean(w) && w.amount === undefined && inList(CLASS[name], w);

function compileItem(raw) {
  const item = {};
  if (raw === '$') return { end: true };
  if (raw === '^') return { begin: true };
  if (/^~\d+$/.test(raw)) return { gap: Number(raw.slice(1)) };
  const body = /^[!<]/.test(raw) ? raw.slice(1) : raw;
  if (raw.startsWith('!')) item.not = true;
  if (raw.startsWith('<')) item.notBefore = true;
  const parts = body.split('|');
  item.amount = parts.includes('#');
  item.number = parts.includes('%');
  item.classes = parts.filter((p) => p.startsWith('@')).map((p) => { if (!CLASS[p.slice(1)]) throw new Error(`no such class: ${p}`); return CLASS[p.slice(1)]; });
  item.words = listOf(parts.filter((p) => !/^[@#%]/.test(p)));
  return item;
}
const compile = (lists) => Object.entries(lists).flatMap(([kind, patterns]) => patterns.map((p) => ({ kind, items: p.split(/\s+/).map(compileItem) })));
const SEQUENCES = compile(PATTERNS);
const NOT_SEQUENCES = compile(ONLY_NOT);
const WHO_SEQUENCES = compile(WHO);
const WHO_BEHIND_SEQUENCES = compile(WHO_BEHIND);

function fits(item, w) {
  if (!w) return false;
  if (w.amount !== undefined) return item.amount;
  if (item.number && w.isNumber) return true;
  return item.classes.some((c) => inList(c, w)) || inList(item.words, w);
}

const EMPTY = new Set(['hi', 'bhi', 'b', 'to', 'abhi', 'abi', 'tak', 'tk', 'still', 'yet', 'ہی', 'بھی', 'تو', 'ابھی', 'تک'].map(wordKey));
const NUMBER_WORDS = new Set([...CLAIM_NUMBERS.keys()].map(normalizeText));

// ---- the words of the text ----
const STOP = /[.!?;\n۔؟]/;
const COMMA = /[,،:()–-]/;
function readTokens(text) {
  const words = readWords(text);
  const amounts = readAmounts(text);
  const out = [];
  let a = 0;
  for (let i = 0; i < words.length; i += 1) {
    const amount = amounts[a]?.first === i ? amounts[a] : null;
    const w = words[i];
    const key = wordKey(w.text);
    out.push({
      start: w.start, end: amount ? amount.end : w.end, text: w.text, key, isNumber: !amount && (w.number !== null || NUMBER_WORDS.has(w.text)),
      stop: STOP.test(w.before) && !(/^\s*\.\s*$/.test(w.before) && w.number !== null), comma: COMMA.test(w.before),
      ...(amount ? { amount: a } : {}),
    });
    if (amount) { i = amount.last; a += 1; }
  }
  for (const w of out) w.joiner = isA('joiner', w);
  return { tokens: out, amounts };
}
// what a gap has to pay to go to word i: 1 for the word, more over a comma or "aur"; a full stop cannot be crossed
const price = (w) => (w.stop ? Infinity : 1 + (w.comma ? 2 : 0));

// Does this word stand in front of place `at`? "pasand nahi aya": over "nahi" and small words like "bhi"
function standsBefore(tokens, item, at) {
  for (let j = at - 1, steps = 0; j >= 0 && steps < 3; j -= 1, steps += 1) {
    if (!tokens[j + 1] || tokens[j + 1].stop) return false;
    if (fits(item, tokens[j])) return true;
    if (!isA('not', tokens[j]) && !EMPTY.has(tokens[j].key)) return false;
  }
  return false;
}

// All ways to find a sequence that begins at word i (the first one is enough). -> the numbers of the found words, or null
function matchAt(tokens, items, i, work = false) {
  let start = 0;
  if (items[0].not) { if (standsBefore(tokens, items[0], i)) return null; start = 1; }
  const step = (k, at, found) => {
    if (k === items.length) return found;
    const item = items[k];
    if (item.end) return !tokens[at] || tokens[at].stop || tokens[at].comma || tokens[at].joiner || isA('particle', tokens[at]) ? step(k + 1, at, found) : null;
    if (item.begin) return at === 0 || (tokens[at] && (tokens[at].stop || tokens[at].comma || tokens[at - 1].joiner)) ? step(k + 1, at, found) : null;
    if (item.notBefore) return standsBefore(tokens, item, at) ? null : step(k + 1, at, found);
    if (item.not) return tokens[at] && !tokens[at].stop && fits(item, tokens[at]) ? null : step(k + 1, at, found);
    if (item.gap !== undefined) {
      let cost = 0;
      for (let j = at; j <= at + item.gap && j < tokens.length; j += 1) {
        if (tokens[j].stop) return null;
        if (j > at && tokens[j].comma && cost + 1 > item.gap) return null;
        const hit = step(k + 1, j, found);
        if (hit) return hit;
        if (tokens[j].amount !== undefined || (work && isA('money', tokens[j]))) return null; // never over another amount; "saari payment kar di" is no work
        cost += price(tokens[j]);
        if (cost > item.gap) return null;
      }
      return null;
    }
    const w = tokens[at];
    if (!w || (k > start && w.stop) || !fits(item, w)) return null;
    return step(k + 1, at + 1, [...found, at]);
  };
  return step(start, i, []);
}

// ---- "not" ----
const ENGLISH_NOT = new Set(['not', 'never', 'nt', 'cannot', 'without', 'neither', 'nobody', 'none'].map(wordKey));
const VERBS = ['verb', 'light', 'giving', 'gave', 'got', 'handed', 'stem', 'made', 'came', 'reached', 'broke', 'gotbroken', 'runs', 'asked', 'leave', 'cancel'];
const isVerb = (w) => VERBS.some((n) => isA(n, w));
const NE_WORDS = new Set(['ne', 'nay', 'نے'].map(wordKey));
const FUTURE = new Set(['dunga', 'doonga', 'dungi', 'doongi', 'denge', 'dega', 'degi', 'karunga', 'karungi', 'karega', 'دوں', 'دونگا', 'دیں'].map(wordKey));
const WILL = new Set(['will', 'would', 'wo', 'shall'].map(wordKey));
const BEHIND_ONLY = new Set(['baghair', 'bagair', 'bghair', 'بغیر'].map(wordKey)); // "saaf kiye baghair"
const CONTENT = Object.keys(CLASS).filter((n) => !['not', 'particle', 'light', 'joiner', 'contrast', 'first', 'stem', 'all', 'shut', 'already', 'says', 'someone', 'other', 'mine', 'place'].includes(n));
const isContent = (w) => CONTENT.some((n) => isA(n, w));
function attachNots(tokens) {
  const targets = new Set();
  let until = false; // "jab tak theek nahi karega": a condition, not something that happened
  tokens.forEach((w, n) => {
    if (w.stop || w.comma) until = false;
    if (w.key === 'until' || w.key === 'unless' || (['jab', 'جب'].includes(w.key) && ['tak', 'tk', 'تک'].includes(tokens[n + 1]?.key))) until = true;
    if (!isA('not', w)) return;
    if (until) { until = false; return; }
    if (FUTURE.has(tokens[n + 1]?.key) || WILL.has(tokens[n - 1]?.key)) return; // "nahi dunga", "I will not pay": a plan
    const open = (j) => tokens[j] && !tokens[j].stop && !tokens[j].comma && !tokens[j].joiner;
    if (ENGLISH_NOT.has(w.key)) {
      for (let j = n + 1; j <= n + 6 && open(j); j += 1) if (isContent(tokens[j])) { targets.add(j); return; }
      return;
    }
    if (w.key === 'na' && !(open(n + 1) && isVerb(tokens[n + 1]))) return; // "thi na hamari": only a small word
    if (BEHIND_ONLY.has(w.key)) { for (let j = n - 1; j >= n - 3 && open(j + 1) && j >= 0; j -= 1) targets.add(j); return; }
    const ahead = []; // the next words, small words left out
    for (let j = n + 1; j <= n + 4 && open(j) && tokens[j].amount === undefined; j += 1) if (!isA('particle', tokens[j])) ahead.push(j);
    const behind = [];
    for (let j = n - 1, from = n; j >= n - 5 && j >= 0 && open(from) ; from = j, j -= 1) if (!isA('particle', tokens[j]) && !isA('not', tokens[j])) behind.push(j);
    const verb = (j) => j !== undefined && isVerb(tokens[j]);
    const back = () => { for (const j of behind) { targets.add(j); if (!isA('light', tokens[j])) return; } };
    if (verb(ahead[0])) { targets.add(ahead[0]); if (isA('light', tokens[ahead[0]])) back(); return; }
    if (NE_WORDS.has(tokens[n - 1]?.key)) return; // "customer ne cancel ki, main ne nahi"
    if (verb(behind[0])) { back(); return; }
    const later = ahead.slice(0, 3).find(verb);
    if (later !== undefined) { for (const j of ahead) { targets.add(j); if (j === later) break; } return; }
    if (behind.length) back(); else if (ahead.length) targets.add(ahead[0]);
  });
  return targets;
}

// ---- what somebody else says ----
const WORK_KINDS = new Set(['finished', 'not_finished', 'bad_quality']);
const KEEP_WHEN_SAID = new Set(['asked_more', 'extra_cost', 'price', 'behaviour']);
const SAY = new Set(['keh', 'kah', 'bol', 'کہہ', 'بول'].map(wordKey)); // "keh raha hai"
function saidByOther(tokens) {
  const said = new Set();
  tokens.forEach((w, i) => {
    if (!isA('says', w) && !(SAY.has(w.key) && isA('light', tokens[i + 1]) && !['kar', 'kr', 'کر'].includes(tokens[i + 1].key))) return;
    if ([1, 2].some((d) => isA('first', tokens[i - d]) || isA('mine', tokens[i - d]))) return;
    for (let j = i + 1; j < tokens.length && !tokens[j].stop && !isA('contrast', tokens[j]) && !(tokens[j].comma && j - i > 3); j += 1) said.add(j);
  });
  return said;
}

// ---- who cancelled ----
const FIRST = new Set(['main', 'mein', 'me', 'mai', 'men', 'mainay', 'maine', 'mene', 'meine', 'hum', 'ham', 'humne', 'i', 'we', 'میں', 'ہم'].map(wordKey));
const NE = new Set(['ne', 'nay', 'نے'].map(wordKey));
const SELF = new Set(['khud', 'خود'].map(wordKey));
function whoCancelled(tokens, at) {
  let best = { who: null, far: 9 };
  const far = (from, to) => { let sum = Math.abs(to - from); for (let j = Math.min(from, to) + 1; j <= Math.max(from, to); j += 1) sum += tokens[j].stop ? 20 : tokens[j].comma || tokens[j].joiner ? 2 : 0; return sum; };
  const look = (sequences, behind) => {
    for (const { kind, items } of sequences) for (let i = 0; i < tokens.length; i += 1) {
      const m = matchAt(tokens, items, i);
      if (!m || (behind ? m[0] < at : m.at(-1) > at)) continue;
      const f = behind ? far(at, m[0]) + 2 : far(m.at(-1), at);
      if (f < best.far) best = { who: kind, far: f };
    }
  };
  look(WHO_SEQUENCES, false);
  look(WHO_BEHIND_SEQUENCES, true);
  // "customer ne", "khatoon ne": somebody who is not the speaker
  for (let i = 1; i < tokens.length; i += 1) {
    if (!NE.has(tokens[i].key) || tokens[i].stop || FIRST.has(tokens[i - 1].key) || FIRST.has(tokens[i - 2]?.key)) continue;
    const f = i < at ? far(i, at) : far(at, i) + 2;
    if (f < best.far) best = { who: 'other', far: f };
  }
  if (best.who) return best.who;
  // "aur khud hi cancel kar di": the one who was spoken of last
  if (![1, 2, 3].some((d) => SELF.has(tokens[at - d]?.key))) return null;
  for (let i = at - 1; i >= 0; i -= 1) { if (FIRST.has(tokens[i].key)) return 'me'; if (isA('someone', tokens[i]) || isA('other', tokens[i]) || tokens[i].stop) return 'other'; }
  return 'other';
}

// "koi extra paise nahi mange", "any": nothing of the kind happened
const ANY = new Set(['koi', 'kisi', 'any', 'کوئی', 'کسی'].map(wordKey));
function deniedAny(tokens, nots, at) {
  if (![1, 2].some((d) => ANY.has(tokens[at[0] - d]?.key))) return false;
  for (let j = at[0]; j < tokens.length && j <= at.at(-1) + 3 && !(j > at[0] && tokens[j].stop); j += 1) if (nots.has(j)) return true;
  return false;
}

// ---- all together ----
// -> [{ kind, at: [numbers of the found words], negated }]
function findMatches(tokens) {
  const nots = attachNots(tokens);
  const said = saidByOther(tokens);
  const out = [];
  const run = (sequences, needsNot) => {
    for (const { kind, items } of sequences) {
      for (let i = 0; i < tokens.length; i += 1) {
        const at = matchAt(tokens, items, i, WORK_KINDS.has(kind));
        if (!at) continue;
        const negated = at.some((j) => nots.has(j));
        if (said.has(at[0]) && !KEEP_WHEN_SAID.has(kind)) continue;
        if (needsNot) { if (negated) out.push({ kind, at, negated }); continue; }
        const pair = PAIRS[kind];
        if (!pair && !Object.values(PAIRS).includes(kind) && deniedAny(tokens, nots, at)) continue;
        if (negated && !pair) continue;
        out.push({ kind: negated ? pair : kind, at, negated });
      }
    }
  };
  run(SEQUENCES, false);
  run(NOT_SEQUENCES, true);
  return out;
}

const near = (a, b, tokens) => { // words between two found places; infinite over a full stop
  const [x, y] = a <= b ? [a, b] : [b, a];
  let cost = y - x;
  for (let j = x + 1; j <= y; j += 1) { if (tokens[j].stop) return Infinity; if (tokens[j].comma || tokens[j].joiner) cost += 1; }
  return cost;
};

function resolve(matches, tokens) {
  const by = Map.groupBy(matches, (m) => m.kind);
  const drop = (kind, test) => { const left = (by.get(kind) ?? []).filter((m) => !test(m)); if (left.length) by.set(kind, left); else by.delete(kind); };
  const touches = (m, kind, far) => (by.get(kind) ?? []).some((o) => o.at.some((a) => m.at.some((b) => near(a, b, tokens) <= far)));
  // "dair se aya", "came late": only the time is meant
  for (const kind of ['came', 'not_came']) drop(kind, (m) => touches(m, 'wrong_time', 3));
  // "5000 aaye": money came, not the worker
  for (const kind of ['came', 'not_came']) drop(kind, (m) => tokens.some((w, i) => i < m.at[0] && (w.amount !== undefined || isA('money', w) || isA('handed', w)) && near(i, m.at[0], tokens) <= 6
    && !tokens.slice(i + 1, m.at[0]).some((x) => isVerb(x) || x.joiner || isA('someone', x) || isA('first', x))));
  // "it was already broken before"
  drop('damage', (m) => tokens.some((w, i) => isA('already', w) && near(i, m.at[0], tokens) <= 4));
  // who did not come did no bad work: then "the tap is leaking" is the reason why he was called
  if (by.has('not_came') && !by.has('came')) by.delete('bad_quality');
  // "extra maang raha hai" asks for more
  drop('extra_cost', (m) => touches(m, 'asked_more', 0) || (touches(m, 'asked_more', 4) && isA('upar', tokens[m.at[0]])));
  // "more than what was agreed", "tay se zyada": no price is said
  drop('price', (m) => (by.get('asked_more') ?? []).some((o) => o.at.some((i) => tokens[i].amount === undefined && m.at.includes(i))));
  // two sides found: a claim that is only made of the words of the negated one falls away
  for (const [plus, minus] of Object.entries(PAIRS)) {
    const negatives = by.get(minus);
    if (!negatives) continue;
    const taken = new Set(negatives.flatMap((m) => m.at));
    drop(plus, (m) => m.at.some((i) => taken.has(i) && tokens[i].amount === undefined));
  }
  // "he says nobody came, but I was there"
  if (by.has('came')) by.delete('not_came');
  // "remaining amount", "1500 baqi": money is left, not work; and what is only half done is not done
  drop('not_finished', (m) => m.at.some((i) => isA('owing', tokens[i]) || tokens[i].key === 'left') && tokens.some((w, i) => (w.amount !== undefined || isA('money', w)) && !m.at.includes(i) && m.at.some((a) => near(a, i, tokens) <= 2)));
  if (by.has('not_finished')) by.delete('finished');
  const shares = (m, kind) => (by.get(kind) ?? []).some((o) => o.at.some((i) => m.at.includes(i)));
  drop('bad_quality', (m) => shares(m, 'behaviour'));
  drop('paid', (m) => (by.get('extra_cost') ?? []).some((o) => o.at.some((i) => tokens[i].amount === undefined && m.at.includes(i))));
  return by;
}

// Each amount belongs to one claim: of all ways to give the amounts to the claims the one with the shortest distances is taken.
// Only "3000 was agreed and I paid it" gives one number to two claims.
const AMOUNT_FAR = 9;
function giveAmounts(by, tokens, amounts, taken = []) {
  const places = tokens.flatMap((w, i) => (w.amount === undefined || taken.includes(i) ? [] : [i])).slice(0, 8);
  const kinds = MONEY_CLAIMS.filter((k) => by.has(k));
  const wordsAt = new Map(kinds.map((k) => [k, by.get(k).flatMap((m) => m.at.filter((i) => tokens[i].amount === undefined))]));
  // the usual side is nearer: "5000 diye", but "paid 5000"
  const breaks = (a, b) => tokens.slice(Math.min(a, b) + 1, Math.max(a, b) + 1).filter((w) => w.comma || w.joiner).length;
  const far = (i, place) => near(i, place, tokens) + breaks(i, place) + (isA('leads', tokens[i]) === (place < i) ? 1.5 : 0);
  const sum = (kind, place) => (kind === 'paid' && [1, 2, -1].some((d) => isA('sum', tokens[place + d])) ? 3 : 0);
  const cost = (kind, place) => Math.min(...wordsAt.get(kind).map((i) => far(i, place))) - sum(kind, place);
  let best = { total: Infinity, given: new Map() };
  const choose = (n, total, given) => {
    if (total >= best.total) return;
    if (n === kinds.length) { best = { total, given: new Map(given) }; return; }
    for (const place of places) {
      if ([...given.values()].includes(place)) continue;
      const c = cost(kinds[n], place);
      if (c <= AMOUNT_FAR) choose(n + 1, total + c, new Map([...given, [kinds[n], place]]));
    }
    choose(n + 1, total + AMOUNT_FAR + 1, given);
  };
  choose(0, 0, new Map());
  const result = new Map([...best.given].map(([kind, place]) => [kind, amounts[tokens[place].amount].value]));
  for (const kind of kinds) {
    if (result.has(kind)) continue;
    const it = wordsAt.get(kind).find((i) => isA('same', tokens[i + 1]) || isA('same', tokens[i - 1]));
    const before = places.filter((place) => it !== undefined && place < it).at(-1);
    if ((kind === 'paid' || kind === 'not_paid') && before !== undefined) result.set(kind, amounts[tokens[before].amount].value);
  }
  // "the 1200 for the extra work are still missing"
  const [extra, missing] = ['extra_cost', 'not_paid'];
  if (places.length === 1 && by.has(extra) && by.has(missing) && result.has(extra) !== result.has(missing)) for (const k of [extra, missing]) result.set(k, amounts[tokens[places[0]].amount].value);
  return { result, used: [...taken, ...best.given.values()] };
}

const wordsOf = (matches, tokens, text) => {
  const at = [...new Set(matches.flatMap((m) => m.at))].sort((a, b) => a - b);
  const runs = [];
  for (const i of at) { const last = runs.at(-1); if (last && last.to === i - 1) last.to = i; else runs.push({ from: i, to: i }); }
  return [...new Set(runs.map((r) => text.slice(tokens[r.from].start, tokens[r.to].end)))].slice(0, 6);
};

// kind -> its found words, with amounts and `who`: the same for the rules and for the model
function finish(by, { tokens, amounts, text }, source, taken = []) {
  const { result, used } = giveAmounts(by, tokens, amounts, taken);
  if (!result.has('price')) by.delete('price'); // a price without an amount says nothing
  const claims = CLAIM_KINDS.filter((k) => by.has(k)).map((kind) => ({
    kind, amount: CLAIMS[kind].value === 'amount' ? result.get(kind) ?? null : null,
    who: kind === 'cancelled' && by.get(kind)[0].at.length ? whoCancelled(tokens, by.get(kind)[0].at[0]) : null,
    words: wordsOf(by.get(kind), tokens, text), source,
  }));
  return { claims, used };
}
const reading = (raw) => { const text = typeof raw === 'string' ? raw : ''; return { text, ...readTokens(text) }; };

// -> { claims: [{ kind, amount, who, words, source: 'rules' }], amounts: [values], used: [places of the amounts that belong to a claim] }
export function findByRules(raw) {
  const read = reading(raw);
  const { claims, used } = finish(resolve(findMatches(read.tokens), read.tokens), read, 'rules');
  return { claims, amounts: read.amounts.map((a) => a.value), used };
}
// The claims of the model (model.js says the kinds and the places of their words) get their amounts and `who` in the same way.
export function completeModelClaims(raw, found, { used = [] } = {}) {
  const read = reading(raw);
  const by = new Map(found.map(({ kind, places }) => [kind, [{ kind, at: places.map((p) => read.tokens.findIndex((w) => w.start === p)).filter((i) => i >= 0).sort((a, b) => a - b) }]]));
  return { claims: finish(by, read, 'model', used).claims, amounts: read.amounts.map((a) => a.value) };
}
