// Checks the new training data of the second reader, and adds to it while it is being written. Run in .\backend:
//   npm run claims:check-training                                 the whole set (or, while it is written, the part that is there)
//   npm run claims:check-training -- --from T021 --to T040        counts and targets of one part
//   npm run claims:check-training -- --add <file.json>            checks up to 5 cases, adds them, deletes the file
//   npm run claims:check-training -- --add-without <file.json>    the same for up to 30 texts without a claim
// It prints ids, counts and errors, NEVER a sentence. Several writers may add at the same time: a lock file keeps their steps apart.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { statementId, toStatementsCsv } from '../dataset.js';
import { NAMES, PARTS, TRAINING_DIR, TRAINING_TARGETS, checkTraining, loadNew, loadOldTexts, trainingCaseErrors, withoutClaimErrors } from './data.js';

const NOTE = 'Made-up cases for training, not collected from people. The labels follow config/claims.js. No facts and no results.';

function save(dir, { cases, without }) {
  const put = (name, text) => { writeFileSync(join(dir, `${NAMES[name]}.new`), text); renameSync(join(dir, `${NAMES[name]}.new`), join(dir, NAMES[name])); };
  const sorted = [...cases].sort((a, b) => (a.id < b.id ? -1 : 1));
  if (sorted.length) {
    put('statements', toStatementsCsv(sorted.flatMap((c) => c.statements.map((x) => ({ id: statementId(c.id, x.by, x.script), situation: c.id, by: x.by, script: x.script, text: x.text, tags: x.tags })))));
    put('cases', `{\n "synthetic": true,\n "note": "${NOTE}",\n "cases": [\n${sorted.map(({ statements: _s, ...c }) => `  ${JSON.stringify(c)}`).join(',\n')}\n ]\n}\n`); // eslint-disable-line no-unused-vars
  }
  if (without.length) put('without', toStatementsCsv(without.map((x) => ({ id: x.id, situation: x.id, by: x.by, script: x.script, text: x.text, tags: [] }))));
}

function print({ errors, warnings, counts }, log) {
  const pct = (x) => `${Math.round(x * 1000) / 10}%`;
  const list = (o) => Object.entries(o).map(([k, n]) => `${k} ${n}`).join(', ');
  log(`${counts.situations} cases, ${counts.statements} statements, claims per person ${counts.claimsPerPerson.toFixed(2)}, main null ${counts.mainNull}; ${counts.without} texts without a claim (${list(counts.withoutScripts)}; from a customer ${counts.withoutCustomers})`);
  log(`kinds of cases: ${list(counts.kinds)}`);
  log(`cases that hold each claim: ${list(counts.claimSituations)}`);
  log(`statements: with an amount ${pct(counts.withAmount)}, no punctuation ${pct(counts.noPunctuation)}, 8 words or fewer ${pct(counts.short)}, 30 words or more ${pct(counts.long)}, other_number ${pct(counts.otherNumber)}, typo (roman_urdu, mixed) ${pct(counts.typo)}, unusual ${pct(counts.unusual)}`);
  for (const w of warnings) log(`not yet: ${w}`);
  for (const e of errors.slice(0, 60)) log(`ERROR ${e}`);
  log(errors.length ? `${errors.length} errors` : 'no errors');
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function withLock(dir, waitMs, work) {
  const lock = join(dir, '.lock');
  const until = Date.now() + waitMs;
  for (;;) {
    try { writeFileSync(lock, String(process.pid), { flag: 'wx' }); break; } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      if (Date.now() > until) throw new Error('another writer is adding right now: try again in a moment', { cause: err });
      sleep(100);
    }
  }
  try { return work(); } finally { rmSync(lock, { force: true }); }
}

function readList(file, most) {
  let added;
  try { added = JSON.parse(readFileSync(file, 'utf8')); } catch (err) { throw new Error(`the file is not JSON (${err.name})`, { cause: err }); } // never the text of the error: it may hold a part of a sentence
  const list = Array.isArray(added) ? added : [added];
  if (list.length < 1 || list.length > most) throw new Error(`add 1 to ${most} at a time`);
  return list;
}
function add(file, without, { dir, old, log }) {
  const have = loadNew(dir);
  const list = readList(file, without ? 30 : 5);
  const number = (i) => `N${String(have.without.length + i + 1).padStart(3, '0')}`;
  const fresh = without ? list.map(({ by, script, text } = {}, i) => ({ id: number(i), by, script, text })) : list;
  const ids = new Set(have.cases.map((c) => c.id));
  let errors = without ? fresh.flatMap(withoutClaimErrors) : [...fresh.flatMap(trainingCaseErrors), ...fresh.filter((c) => ids.has(c?.id)).map((c) => `${c.id}: this case is there already`)];
  const next = { cases: without ? have.cases : [...have.cases, ...fresh], without: without ? [...have.without, ...fresh] : have.without };
  if (!errors.length) errors = checkTraining({ ...next, old }, { partial: true }).errors;
  if (errors.length) {
    for (const e of errors) log(`ERROR ${e}`);
    throw new Error('nothing was added: correct the file and try again');
  }
  save(dir, next);
  rmSync(file);
  log(`added ${fresh.map((x) => x.id).join(', ')}; there are ${next.cases.length} cases and ${next.without.length} texts without a claim now`);
}

export function run(argv, { dir = TRAINING_DIR, old = null, log = console.log, waitMs = 30000 } = {}) {
  const value = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
  const older = () => old ?? loadOldTexts();
  try {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    for (const flag of ['--add', '--add-without']) if (value(flag)) {
      withLock(dir, waitMs, () => add(resolve(value(flag)), flag === '--add-without', { dir, old: older(), log }));
      return 0;
    }
    const have = loadNew(dir);
    const [from, to] = [value('--from'), value('--to') ?? 'T999'];
    const cases = from ? have.cases.filter((c) => c.id >= from && c.id <= to) : have.cases;
    const place = from ? (Number(from.slice(1)) - 1) / 20 : -1;
    const kinds = cases.length === 20 && Number.isInteger(place) ? PARTS[place] : null;
    const complete = !from && have.cases.length === TRAINING_TARGETS.cases && have.without.length === TRAINING_TARGETS.without;
    const result = checkTraining({ cases, without: from ? [] : have.without, old: older() }, { partial: !complete, kinds });
    print(result, log);
    return result.errors.length ? 1 : 0;
  } catch (err) {
    log(err.message);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = run(process.argv.slice(2));
