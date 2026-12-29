// The data of the second reader: the old statements, the new cases T001 to T100, the texts without a claim
// N001 to N120, and the checks of the new ones. IMPORTANT: no message ever holds a sentence, only ids and counts.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLAIM_KINDS } from '../../../config/claims.js';
import { hasContactInfo } from '../../../services/booking/contactInfo.js';
import { toWesternDigits } from '../../../services/skillExtractor/normalize.js';
import { CNIC_LIKE } from '../../../validators/common.js';
import { hasUrduLetters, wordCount } from '../../textHelpers.js';
import { FILES as OLD_FILES, PEOPLE, SCRIPTS, TARGETS, TEXT_MAX, caseErrors, countSet, parseStatements } from '../dataset.js';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const TRAINING_DIR = join(HERE, 'training');
export const NAMES = Object.freeze({ cases: 'cases-v1.json', statements: 'statements-v1.csv', without: 'without-claims-v1.csv' });
export const UNUSUAL = 'unusual';

// How many cases of each kind a part of 20 has
const part = (payment, quality, overcharge, damage, behaviour, completion_contested, no_show_contested, cancellation_fault) => Object.freeze({ payment, quality, overcharge, damage, behaviour, completion_contested, no_show_contested, cancellation_fault });
export const PARTS = Object.freeze([part(5, 3, 3, 2, 2, 2, 1, 2), part(5, 3, 3, 2, 2, 2, 1, 2), part(5, 3, 3, 2, 2, 2, 1, 2), part(5, 3, 2, 2, 2, 2, 2, 2), part(4, 4, 2, 2, 2, 2, 2, 2)]);
export const TRAINING_TARGETS = Object.freeze({
  cases: 100, kinds: part(24, 16, 13, 10, 10, 10, 7, 10), claimCases: 12, claimCasesInPart: 3, unusual: 0.5, without: 120, withoutWords: Object.freeze([2, 40]),
});

// ---- one case ----
// The checks of the first set, for a case without facts and results: those two are not part of this set.
export function trainingCaseErrors(c) {
  if (!/^T\d{3}$/.test(c?.id ?? '')) return ['a case without a right id (T001)'];
  const errors = [];
  if ('facts' in c) errors.push('there must be no facts in this set');
  const people = {};
  for (const by of PEOPLE) {
    const p = c.people?.[by];
    if (Array.isArray(p?.claims) && p.claims.some((x) => 'result' in x)) errors.push(`${by}: there must be no result in this set`);
    people[by] = p && Array.isArray(p.claims) ? { ...p, claims: p.claims.map((x) => ({ ...x, result: 'no_record' })) } : p;
  }
  const statements = Array.isArray(c.statements) ? c.statements.map((s) => ({ ...s, tags: Array.isArray(s?.tags) ? s.tags.filter((t) => t !== UNUSUAL) : s?.tags })) : c.statements;
  const { facts: _facts, ...rest } = c; // eslint-disable-line no-unused-vars
  errors.push(...caseErrors({ ...rest, id: c.id.replace('T', 'S'), people, statements }).map((e) => e.replace(/^S\d{3}: /, '')).filter((e) => e !== 'facts are missing'));
  return errors.map((e) => `${c.id}: ${e}`);
}

// ---- one text without a claim ----
export function withoutClaimErrors(x, number) {
  const name = x?.id ?? `text ${number}`;
  if (!PEOPLE.includes(x?.by) || !SCRIPTS.includes(x?.script)) return [`${name}: by or script is wrong`];
  if (typeof x.text !== 'string' || !x.text.trim() || x.text !== x.text.trim() || /[\r\n]/.test(x.text)) return [`${name}: the text must be one line without spaces around it`];
  const errors = [];
  const [low, high] = TRAINING_TARGETS.withoutWords;
  if (wordCount(x.text) < low || wordCount(x.text) > high || x.text.length > TEXT_MAX) errors.push(`it must have ${low} to ${high} words`);
  if (hasContactInfo(x.text) || CNIC_LIKE.test(toWesternDigits(x.text))) errors.push('contact data or a CNIC number (or 10 digits in a row)');
  if (x.script === 'urdu' && !hasUrduLetters(x.text)) errors.push('no Urdu letters');
  if (['english', 'roman_urdu'].includes(x.script) && hasUrduLetters(x.text)) errors.push('Urdu letters in a text that should have none');
  return errors.map((e) => `${name}: ${e}`);
}

// ---- everything together ----
const tokens = (text) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean));
// Pairs of ids whose words are nearly the same (as in the first set): each new text against the new ones after it and against the old ones.
export function nearlySame(rows, old = []) {
  const withWords = (list) => list.filter((r) => typeof r.text === 'string').map((r) => ({ id: r.id, words: tokens(r.text) }));
  const [mine, others] = [withWords(rows), withWords(old)];
  const same = (a, b) => {
    if (Math.min(a.size, b.size) < TARGETS.nearDuplicate * Math.max(a.size, b.size)) return false;
    let both = 0;
    for (const t of a) if (b.has(t)) both += 1;
    return both / (a.size + b.size - both) >= TARGETS.nearDuplicate;
  };
  return mine.flatMap((a, i) => [...mine.slice(i + 1), ...others].filter((b) => same(a.words, b.words)).map((b) => [a.id, b.id]));
}

export function countTraining({ cases, without }) {
  const { rows, counts } = countSet(cases.filter((c) => c && typeof c === 'object'));
  const share = (f) => (rows.length ? rows.filter(f).length / rows.length : 0);
  return {
    rows,
    counts: {
      ...counts, unusual: share((r) => r.tags?.includes(UNUSUAL)), without: without.length,
      withoutScripts: Object.fromEntries(SCRIPTS.map((s) => [s, without.filter((x) => x.script === s).length])), withoutCustomers: without.filter((x) => x.by === 'customer').length,
    },
  };
}
// partial: while the set is being written; a target that is not met is then only a warning. kinds: the numbers of one part.
export function checkTraining({ cases, without, old }, { partial = false, kinds = null } = {}) {
  const errors = [...cases.flatMap(trainingCaseErrors), ...without.flatMap((x, i) => withoutClaimErrors(x, i + 1))];
  if (new Set(cases.map((c) => c?.id)).size !== cases.length) errors.push('a case id is used twice');
  const { rows, counts } = countTraining({ cases, without });
  for (const [a, b] of nearlySame([...rows, ...without], old)) errors.push(`nearly the same sentence: ${a} and ${b}`);

  const targets = [];
  const need = (ok, text) => { if (!ok) targets.push(`target: ${text}`); };
  const pct = (x) => `${Math.round(x * 1000) / 10}%`;
  const T = TRAINING_TARGETS;
  if (!partial) need(cases.length === T.cases && rows.length === 8 * T.cases, `${cases.length} cases instead of ${T.cases}`);
  for (const [k, n] of Object.entries(kinds ?? (partial ? {} : T.kinds))) need(counts.kinds[k] === n, `${counts.kinds[k]} cases of the kind ${k} instead of ${n}`);
  const often = partial ? T.claimCasesInPart : T.claimCases;
  if (cases.length) for (const k of CLAIM_KINDS) need(counts.claimSituations[k] >= often, `the claim ${k} is in ${counts.claimSituations[k]} cases, at least ${often} are needed`);
  if (cases.length) {
    const within = (x, [low, high], what) => need(x >= low && x <= high, `${what}: ${Math.round(x * 100) / 100}, it should be between ${low} and ${high}`);
    within(counts.claimsPerPerson, TARGETS.claimsMean, 'claims per person');
    within(counts.withAmount, TARGETS.amountShare, 'share of statements with an amount');
    for (const [x, least, what] of [
      [counts.noPunctuation, TARGETS.noPunctuation, 'statements without any punctuation'], [counts.short, TARGETS.short, 'statements with 8 words or fewer'], [counts.long, TARGETS.long, 'statements with 30 words or more'],
      [counts.otherNumber, TARGETS.otherNumber, 'statements with the tag other_number'], [counts.typo, TARGETS.typo, 'roman_urdu and mixed statements with the tag typo'], [counts.unusual, T.unusual, 'statements with the tag unusual'],
    ]) need(x >= least, `only ${pct(x)} ${what}, at least ${pct(least)} are needed`);
  }
  if (!partial) {
    need(without.length === T.without && Object.values(counts.withoutScripts).every((n) => n === T.without / 4), `${without.length} texts without a claim instead of ${T.without} (30 for each way of writing)`);
    need(Math.abs(counts.withoutCustomers - T.without / 2) <= 6, `${counts.withoutCustomers} of the texts without a claim are from a customer, about half are needed`);
  }
  return { errors: partial ? errors : [...errors, ...targets], warnings: partial ? targets : [], counts };
}

// ---- loading ----
const read = (file) => readFileSync(file, 'utf8');
export function loadNew(dir = TRAINING_DIR) {
  const at = (name) => join(dir, NAMES[name]);
  const byCase = existsSync(at('statements')) ? Map.groupBy(parseStatements(read(at('statements'))), (r) => r.situation) : new Map();
  const cases = existsSync(at('cases')) ? JSON.parse(read(at('cases'))).cases.map((c) => ({ ...c, statements: (byCase.get(c.id) ?? []).map(({ by, script, text, tags }) => ({ by, script, text, tags })) })) : [];
  const without = existsSync(at('without')) ? parseStatements(read(at('without'))).map(({ id, by, script, text }) => ({ id, by, script, text })) : [];
  return { cases, without };
}
export const loadOldTexts = () => parseStatements(read(OLD_FILES.statements)).map(({ id, text }) => ({ id, text }));

// Every statement in one form: { id, situation, by, script, text, card, claims, kinds, part }. part: old_dev, old_test, new, without.
export function loadAll() {
  const split = JSON.parse(read(OLD_FILES.split));
  const old = new Map(JSON.parse(read(OLD_FILES.situations)).situations.map((s) => [s.id, s]));
  const item = (r, person, name) => ({ id: r.id, situation: r.situation, by: r.by, script: r.script, text: r.text, card: person.main, claims: person.claims.map(({ kind, amount = null, who = null }) => ({ kind, amount, who })), kinds: person.claims.map((c) => c.kind), part: name });
  const former = new Set(split.test);
  const { cases, without } = loadNew();
  const byId = new Map(cases.map((c) => [c.id, c]));
  return [
    ...parseStatements(read(OLD_FILES.statements)).map((r) => item(r, old.get(r.situation).people[r.by], former.has(r.situation) ? 'old_test' : 'old_dev')),
    ...parseStatements(read(join(TRAINING_DIR, NAMES.statements))).map((r) => item(r, byId.get(r.situation).people[r.by], 'new')),
    ...without.map((r) => item({ ...r, situation: r.id }, { main: null, claims: [] }, 'without')),
  ];
}
