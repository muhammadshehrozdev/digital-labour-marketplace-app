// Checks the synthetic set, and adds new cases to it while it is being written. Run in .\backend:
//   npm run claims:check-data                       the whole set (or, while it is written, the part that is there)
//   npm run claims:check-data -- --add <file.json>  checks up to 5 cases with their statements, adds them, deletes the file
//   npm run claims:check-data -- --from S031        counts and targets of the cases from this id on (one part of the set)
// It prints ids, counts and errors, NEVER a sentence.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BENCH_DIR, FILES, TARGETS, caseErrors, checkSet, parseStatements, statementId, toStatementsCsv } from './dataset.js';

export function loadSet(files = FILES) {
  if (!existsSync(files.situations)) return [];
  const byCase = Map.groupBy(parseStatements(readFileSync(files.statements, 'utf8')), (r) => r.situation);
  return JSON.parse(readFileSync(files.situations, 'utf8')).situations.map((s) => ({ ...s, statements: byCase.get(s.id) ?? [] }));
}

function saveSet(list, files = FILES) {
  mkdirSync(BENCH_DIR, { recursive: true });
  const cases = list.map(({ statements: _statements, ...s }) => s); // eslint-disable-line no-unused-vars
  const rows = list.flatMap((s) => s.statements.map((x) => ({ id: statementId(s.id, x.by, x.script), situation: s.id, by: x.by, script: x.script, text: x.text, tags: x.tags })));
  writeFileSync(files.statements, toStatementsCsv(rows));
  writeFileSync(files.situations, `{\n "synthetic": true,\n "note": "Made-up cases for testing, not collected from people. The labels follow config/claims.js.",\n "situations": [\n${cases.map((s) => `  ${JSON.stringify(s)}`).join(',\n')}\n ]\n}\n`);
}

function print({ errors, warnings, counts }) {
  const pct = (x) => `${Math.round(x * 1000) / 10}%`;
  console.log(`cases: ${counts.situations} of ${TARGETS.situations}; statements: ${counts.statements}; claims per person: ${counts.claimsPerPerson.toFixed(2)}; "Something else" chosen: ${counts.mainNull}`);
  console.log(`kinds of cases: ${Object.entries(counts.kinds).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  console.log(`cases that hold each claim: ${Object.entries(counts.claimSituations).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  console.log(`results: ${Object.entries(counts.results).map(([k, x]) => `${k} ${pct(x)}`).join(', ')}`);
  console.log(`statements: with an amount ${pct(counts.withAmount)}, no punctuation ${pct(counts.noPunctuation)}, 8 words or fewer ${pct(counts.short)}, 30 words or more ${pct(counts.long)}, other_number ${pct(counts.otherNumber)}, typo (roman_urdu, mixed) ${pct(counts.typo)}`);
  for (const w of warnings) console.log(`not yet: ${w}`);
  for (const e of errors.slice(0, 60)) console.log(`ERROR ${e}`);
  console.log(errors.length ? `${errors.length} errors` : 'no errors');
}

function main(argv) {
  const value = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
  const have = loadSet();
  const file = value('--add');
  if (file) {
    if (existsSync(FILES.split)) throw new Error('the set was split already: it does not change any more');
    let added;
    try { added = JSON.parse(readFileSync(resolve(file), 'utf8')); } catch (err) { throw new Error(`the file is not JSON (${err.name})`, { cause: err }); } // never the text of the error: it may hold a part of a sentence
    const list = Array.isArray(added) ? added : [added];
    if (list.length < 1 || list.length > 5) throw new Error('add 1 to 5 cases at a time');
    const ids = new Set(have.map((s) => s.id));
    const errors = [...list.flatMap(caseErrors), ...list.filter((s) => ids.has(s?.id)).map((s) => `${s.id}: this case is there already`)];
    const all = errors.length ? null : checkSet([...have, ...list], { partial: true });
    if (errors.length || all.errors.length) {
      for (const e of errors.length ? errors : all.errors) console.log(`ERROR ${e}`);
      throw new Error('nothing was added: correct the file and try again');
    }
    saveSet([...have, ...list]);
    rmSync(resolve(file));
    console.log(`added ${list.map((s) => s.id).join(', ')}; there are ${have.length + list.length} cases now`);
    return;
  }
  const from = value('--from');
  const list = from ? have.filter((s) => s.id >= from) : have;
  const result = checkSet(list, { partial: Boolean(from) || have.length < TARGETS.situations });
  print(result);
  if (result.errors.length) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (err) { console.error(err.message); process.exit(1); }
}
