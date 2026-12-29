// The synthetic set of the claims evaluation: its files, its form and its checks. PURE except for the paths.
// IMPORTANT: no message of this file ever holds a sentence. Errors name ids and counts only, so that nobody reads a test statement in
// an output before the one test run. Independence: nothing here knows how the claims are found.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CASE_CARDS, CASE_KINDS, CLAIMS, CLAIM_KINDS, CLAIM_WHO } from '../../config/claims.js';
import { hasContactInfo } from '../../services/booking/contactInfo.js';
import { toWesternDigits } from '../../services/skillExtractor/normalize.js';
import { CNIC_LIKE } from '../../validators/common.js';
import { csvLine, hasUrduLetters, wordCount } from '../textHelpers.js';
import { parseCsv } from '../skill-extraction/dataset.js';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const BENCH_DIR = join(HERE, 'benchmark');
export const DATA_DIR = join(HERE, 'data'); // not in Git
export const FILES = Object.freeze({
  situations: join(BENCH_DIR, 'situations-v1.json'), statements: join(BENCH_DIR, 'statements-v1.csv'), split: join(BENCH_DIR, 'split-v1.json'),
  dev: join(DATA_DIR, 'dev.csv'), test: join(DATA_DIR, 'test.csv'),
});

export const FIRST_LINE = '# SYNTHETIC: written for this project, not collected from people.';
export const COLUMNS = Object.freeze(['id', 'situation', 'by', 'script', 'text', 'tags']);
export const PEOPLE = Object.freeze(['customer', 'worker']);
export const SCRIPTS = Object.freeze(['english', 'roman_urdu', 'urdu', 'mixed']);
export const TAGS = Object.freeze(['amount_in_words', 'other_number', 'typo']);
export const TEXT_MAX = 500;

export const TARGETS = Object.freeze({
  kinds: Object.freeze({ payment: 35, quality: 25, overcharge: 20, damage: 15, behaviour: 15, completion_contested: 15, no_show_contested: 10, cancellation_fault: 15 }),
  situations: 150, statements: 1200, claimSituations: 15, resultShare: 0.15, claimsMean: Object.freeze([1.7, 2.3]), amountShare: Object.freeze([0.4, 0.6]),
  noPunctuation: 0.4, short: 0.15, long: 0.2, otherNumber: 0.1, typo: 0.2, nearDuplicate: 0.8,
});

export const statementId = (situation, by, script) => `${situation}-${by}-${script}`;

export function toStatementsCsv(rows) {
  return `${[FIRST_LINE, COLUMNS.join(','), ...rows.map((r) => csvLine([r.id, r.situation, r.by, r.script, r.text, r.tags.join(';')]))].join('\n')}\n`;
}
export function parseStatements(csv) {
  const [first, ...rest] = csv.split('\n');
  if (first !== FIRST_LINE) throw new Error('the first line must say that the statements are synthetic');
  const [header, ...rows] = parseCsv(rest.join('\n'));
  if (header?.join() !== COLUMNS.join()) throw new Error(`the columns must be ${COLUMNS.join(',')}`);
  return rows.map(([id, situation, by, script, text, tags]) => ({ id, situation, by, script, text, tags: tags ? tags.split(';') : [] }));
}

// ---- the facts ----
const whole = (v) => Number.isInteger(v) && v > 0;
const person = (v) => PEOPLE.includes(v);
const PAYMENT_KINDS = ['advance', 'part', 'final', 'extra_work', 'materials'];
const FACTS = ['record', 'agreed', 'older', 'offers', 'payments', 'done', 'completion', 'noShow', 'contestedBy', 'cancelledBy', 'photos'];

function factErrors(f, s) {
  const errors = [];
  const add = (text) => errors.push(`facts: ${text}`);
  if (!f || typeof f !== 'object') return ['facts are missing'];
  const missing = FACTS.filter((k) => !(k in f));
  if (missing.length) return [`facts: missing ${missing.join(', ')}`];
  if (f.record !== 'sealed') add('record must be "sealed" in this set');
  const versions = [...f.older, ...(f.agreed ? [f.agreed] : []), ...f.offers];
  for (const v of versions) {
    if (![v.version, v.amount, v.quantity, v.total].every(whole) || !person(v.by) || !['job', 'day', 'hour'].includes(v.unit)) add('a version has a wrong field');
    else if (v.total !== v.amount * v.quantity) add(`version ${v.version}: total is not amount x quantity`);
    if (v.advance !== undefined && v.advance !== null && !whole(v.advance)) add(`version ${v.version}: wrong advance`);
  }
  if (new Set(versions.map((v) => v.version)).size !== versions.length) add('a version number is used twice');
  if (!f.agreed && f.older.length) add('older versions without an agreed one');
  if (f.older.some((v, i) => v.version >= (f.older[i + 1] ?? f.agreed)?.version)) add('older versions must have lower numbers, the oldest first');
  for (const p of f.payments) if (!p.id || !PAYMENT_KINDS.includes(p.kind) || !whole(p.amount) || !person(p.by) || !['waiting', 'confirmed', 'disputed'].includes(p.state)) add('a payment has a wrong field');
  if (new Set(f.payments.map((p) => p.id)).size !== f.payments.length) add('a payment id is used twice');
  const pressed = PEOPLE.filter((r) => f.done?.[r] === true);
  if (!PEOPLE.every((r) => typeof f.done?.[r] === 'boolean')) add('done needs true or false for both people');
  if (f.contestedBy !== null) {
    if (!person(f.contestedBy)) add('contestedBy is wrong');
    else if (pressed.length !== 1 || pressed[0] === f.contestedBy) add('a contest needs that only the other person pressed "Work done"');
    if (f.completion !== null) add('a contest needs completion null');
  }
  const reported = f.noShow?.reported;
  if (typeof reported !== 'boolean' || ![null, 'admit', 'dispute', 'no_answer'].includes(f.noShow?.answer) || (!reported && f.noShow.answer !== null)) add('the no-show fields do not fit together');
  if (reported && pressed.length) add('a no-show report needs that nobody pressed "Work done"');
  if (f.cancelledBy !== null && (!person(f.cancelledBy) || pressed.length || reported)) add('a cancellation needs that nobody pressed "Work done" and no no-show report');
  if (![null, 'both', 'auto'].includes(f.completion) || (f.completion === 'both' && pressed.length !== 2) || (f.completion === 'auto' && pressed.length !== 1)) add('completion does not fit the presses');
  if (pressed.length === 2 && f.completion !== 'both') add('completion must be "both" when both pressed');
  if (!Number.isInteger(f.photos) || f.photos < 0 || f.photos > 12) add('photos must be 0 to 12');
  // what the kind of case needs
  const work = f.payments.filter((p) => p.kind !== 'materials' && p.state === 'confirmed').reduce((sum, p) => sum + p.amount, 0);
  if (s.kind === 'payment' && !f.payments.some((p) => p.state === 'disputed') && !(f.completion && f.agreed && work < f.agreed.total)) add('a payment case needs a disputed payment, or a completed booking that is not fully paid');
  if (s.kind === 'quality' && !f.completion) add('a quality case needs a completed booking');
  if (s.kind === 'completion_contested' && (!f.contestedBy || f.contestedBy !== s.openedBy)) add('this case is opened by the person of the contest');
  if (s.kind === 'no_show_contested' && !(reported && f.noShow.answer === 'dispute')) add('this case needs a no-show report that the worker disputes');
  if (s.kind === 'cancellation_fault' && f.cancelledBy !== 'worker') add('this case needs a cancellation by the worker');
  return errors;
}

// ---- one case ----
function peopleErrors(s) {
  const errors = [];
  for (const by of PEOPLE) {
    const p = s.people?.[by];
    const add = (text) => errors.push(`${by}: ${text}`);
    if (!Array.isArray(p?.claims) || p.claims.length < 1 || p.claims.length > 4) { add('1 to 4 claims are needed'); continue; }
    const kinds = p.claims.map((c) => c.kind);
    if (new Set(kinds).size !== kinds.length) add('the same claim is there twice');
    for (const c of p.claims) {
      if (!CLAIM_KINDS.includes(c.kind)) { add('unknown claim'); continue; }
      if (CLAIMS[c.kind].value !== 'amount' && c.amount !== null) add(`${c.kind} has no amount (null)`);
      if (CLAIMS[c.kind].value === 'amount' && c.amount !== null && !whole(c.amount)) add(`${c.kind}: the amount must be whole rupees or null`);
      if (CLAIMS[c.kind].value === 'who' ? ![null, ...CLAIM_WHO].includes(c.who) : c.who !== null) add(`${c.kind}: who is wrong`);
      if (!['same', 'different', 'no_record'].includes(c.result)) add(`${c.kind}: unknown result`);
    }
    if (p.main !== null && (!kinds.includes(p.main) || !(CASE_CARDS[s.kind] ?? []).includes(p.main))) add('main must be one of the claims and one of the cards of this kind of case (or null)');
  }
  return errors;
}

// the whole numbers that are written in digits: "3,000", "1,50,000", Urdu digits
const digitNumbers = (text) => new Set([...toWesternDigits(text.normalize('NFKC')).matchAll(/\d{1,3}(?:[,٬]\d{2,3})+|\d+/g)].map((m) => Number(m[0].replace(/[,٬]/g, ''))));

function statementErrors(s) {
  const errors = [];
  const list = Array.isArray(s.statements) ? s.statements : [];
  for (const by of PEOPLE) for (const script of SCRIPTS) {
    const n = list.filter((x) => x.by === by && x.script === script).length;
    if (n !== 1) errors.push(`${by}-${script}: ${n} statements instead of 1`);
  }
  list.forEach((x, i) => {
    const add = (text) => errors.push(`${x.by}-${x.script}: ${text}`);
    if (!PEOPLE.includes(x.by) || !SCRIPTS.includes(x.script)) { errors.push(`statement ${i + 1}: by or script is wrong`); return; }
    if (typeof x.text !== 'string' || !x.text.trim() || x.text !== x.text.trim() || /[\r\n]/.test(x.text)) { add('the text must be one line without spaces around it'); return; }
    if (x.text.length > TEXT_MAX) add(`longer than ${TEXT_MAX} characters`);
    if (!Array.isArray(x.tags) || x.tags.some((t) => !TAGS.includes(t))) add('unknown tag');
    if (hasContactInfo(x.text) || CNIC_LIKE.test(toWesternDigits(x.text))) add('contact data or a CNIC number (or 10 digits in a row)');
    if (x.script === 'urdu' && !hasUrduLetters(x.text)) add('no Urdu letters');
    if (['english', 'roman_urdu'].includes(x.script) && hasUrduLetters(x.text)) add('Urdu letters in a text that should have none');
    const written = digitNumbers(x.text);
    for (const c of s.people?.[x.by]?.claims ?? []) if (whole(c.amount) && !written.has(c.amount) && !x.tags?.includes('amount_in_words')) add(`the amount of ${c.kind} is not there in digits (or the tag amount_in_words is missing)`);
  });
  return errors;
}

export function caseErrors(s) {
  const errors = [];
  if (!/^S\d{3}$/.test(s?.id ?? '')) return ['a case without a right id (S001)'];
  if (!CASE_KINDS.includes(s.kind)) errors.push('unknown kind of case');
  if (!person(s.openedBy)) errors.push('openedBy is wrong');
  if (['quality', 'overcharge'].includes(s.kind) && s.openedBy !== 'customer') errors.push('openedBy must be the customer');
  if (['no_show_contested', 'cancellation_fault'].includes(s.kind) && s.openedBy !== 'worker') errors.push('openedBy must be the worker');
  if (typeof s.work !== 'string' || s.work.length < 3 || s.work.length > 80) errors.push('work must be a few English words');
  errors.push(...factErrors(s.facts, s), ...peopleErrors(s), ...statementErrors(s));
  return errors.map((e) => `${s.id}: ${e}`);
}

// ---- all cases together ----
const tokens = (text) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean));
function nearDuplicates(rows) {
  const sets = rows.map((r) => tokens(r.text));
  const found = [];
  for (let i = 0; i < rows.length; i += 1) for (let j = i + 1; j < rows.length; j += 1) {
    const [a, b] = [sets[i], sets[j]];
    const small = Math.min(a.size, b.size);
    if (small < TARGETS.nearDuplicate * Math.max(a.size, b.size)) continue;
    let both = 0;
    for (const t of a) if (b.has(t)) both += 1;
    if (both / (a.size + b.size - both) >= TARGETS.nearDuplicate) found.push([rows[i].id, rows[j].id]);
  }
  return found;
}

const share = (list, f) => (list.length ? list.filter(f).length / list.length : 0);
export function countSet(list) {
  const rows = list.flatMap((s) => (s.statements ?? []).map((x) => ({ ...x, id: statementId(s.id, x.by, x.script), claims: s.people?.[x.by]?.claims ?? [] })));
  const people = list.flatMap((s) => PEOPLE.map((by) => s.people?.[by]?.claims ?? []));
  const claims = people.flat();
  const count = (values, keys) => Object.fromEntries(keys.map((k) => [k, values.filter((v) => v === k).length]));
  return {
    rows,
    counts: {
      situations: list.length, statements: rows.length,
      kinds: count(list.map((s) => s.kind), CASE_KINDS),
      claimSituations: Object.fromEntries(CLAIM_KINDS.map((k) => [k, list.filter((s) => PEOPLE.some((by) => (s.people?.[by]?.claims ?? []).some((c) => c.kind === k))).length])),
      claimsPerPerson: people.length ? claims.length / people.length : 0,
      results: Object.fromEntries(['same', 'different', 'no_record'].map((r) => [r, share(claims, (c) => c.result === r)])),
      withAmount: share(rows, (r) => r.claims.some((c) => c.amount !== null)),
      noPunctuation: share(rows, (r) => !/[.,!?;:،۔؟؛]/.test(r.text)),
      short: share(rows, (r) => wordCount(r.text) <= 8), long: share(rows, (r) => wordCount(r.text) >= 30),
      otherNumber: share(rows, (r) => r.tags?.includes('other_number')),
      typo: share(rows.filter((r) => ['roman_urdu', 'mixed'].includes(r.script)), (r) => r.tags?.includes('typo')),
      mainNull: list.flatMap((s) => PEOPLE.map((by) => s.people?.[by]?.main)).filter((m) => m === null).length,
    },
  };
}

// partial: while the set is being written; then a target that is not met is only a warning (against the size of the part).
export function checkSet(list, { partial = false } = {}) {
  const errors = list.flatMap(caseErrors);
  const ids = list.map((s) => s?.id);
  if (new Set(ids).size !== ids.length) errors.push('a case id is used twice');
  const { rows, counts } = countSet(list.filter((s) => s && typeof s === 'object'));
  for (const [a, b] of nearDuplicates(rows.filter((r) => typeof r.text === 'string'))) errors.push(`nearly the same sentence: ${a} and ${b}`);

  const targets = [];
  const need = (ok, text) => { if (!ok) targets.push(`target: ${text}`); };
  const part = partial ? counts.situations / TARGETS.situations : 1;
  const pct = (x) => `${Math.round(x * 1000) / 10}%`;
  if (!partial) need(counts.situations === TARGETS.situations && counts.statements === TARGETS.statements, `${counts.situations} cases and ${counts.statements} statements instead of 150 and 1200`);
  for (const [k, n] of Object.entries(TARGETS.kinds)) need(partial ? counts.kinds[k] >= Math.floor(n * part) : counts.kinds[k] === n, `${counts.kinds[k]} cases of the kind ${k} instead of ${Math.floor(n * part)}`);
  for (const k of CLAIM_KINDS) need(counts.claimSituations[k] >= Math.floor(TARGETS.claimSituations * part), `the claim ${k} is in ${counts.claimSituations[k]} cases, at least ${Math.floor(TARGETS.claimSituations * part)} are needed`);
  const within = (x, [low, high], what) => need(x >= low && x <= high, `${what}: ${Math.round(x * 100) / 100}, it should be between ${low} and ${high}`);
  within(counts.claimsPerPerson, TARGETS.claimsMean, 'claims per person');
  within(counts.withAmount, TARGETS.amountShare, 'share of statements with an amount');
  for (const [r, x] of Object.entries(counts.results)) need(x >= TARGETS.resultShare, `only ${pct(x)} of the claims have the result ${r}, at least 15% are needed`);
  for (const [k, what] of [['noPunctuation', 'statements without any punctuation'], ['short', 'statements with 8 words or fewer'], ['long', 'statements with 30 words or more'], ['otherNumber', 'statements with the tag other_number'], ['typo', 'roman_urdu and mixed statements with the tag typo']]) need(counts[k] >= TARGETS[k], `only ${pct(counts[k])} ${what}, at least ${pct(TARGETS[k])} are needed`);
  return { errors: partial ? errors : [...errors, ...targets], warnings: partial ? targets : [], counts };
}
