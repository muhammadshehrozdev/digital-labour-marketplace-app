// Splits the synthetic set once: 90 cases for development, 60 for the test, by case and balanced by kind of case.
// Run in .\backend:  npm run claims:split
// It writes data/dev.csv and data/test.csv (not in Git) and benchmark/split-v1.json (ids only, in Git). It prints counts, never a text.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CASE_KINDS } from '../../config/claims.js';
import { shuffle } from '../job-analysis/groups.js';
import { seededRandom } from '../skill-extraction/metrics.js';
import { DATA_DIR, FILES, checkSet, parseStatements, toStatementsCsv } from './dataset.js';

export const SPLIT_SEED = 20261227;
export const DEV_SHARE = 0.6;

export function splitSituations(list) {
  const rand = seededRandom(SPLIT_SEED);
  const ordered = [...list].sort((a, b) => (a.id < b.id ? -1 : 1));
  const dev = [];
  const test = [];
  for (const kind of CASE_KINDS) {
    const members = shuffle(ordered.filter((s) => s.kind === kind).map((s) => s.id), rand);
    const take = Math.round(DEV_SHARE * members.length);
    dev.push(...members.slice(0, take));
    test.push(...members.slice(take));
  }
  return { dev: dev.sort(), test: test.sort() };
}

function main() {
  if (existsSync(FILES.split)) throw new Error('the split was made already (benchmark/split-v1.json). It is made once.');
  const cases = JSON.parse(readFileSync(FILES.situations, 'utf8')).situations;
  const text = readFileSync(FILES.statements, 'utf8');
  const rows = parseStatements(text);
  const byCase = Map.groupBy(rows, (r) => r.situation);
  const { errors } = checkSet(cases.map((s) => ({ ...s, statements: byCase.get(s.id) ?? [] })));
  if (errors.length) throw new Error(`the set has ${errors.length} errors: run npm run claims:check-data`);
  const { dev, test } = splitSituations(cases);
  mkdirSync(DATA_DIR, { recursive: true });
  const part = (ids) => rows.filter((r) => ids.includes(r.situation));
  writeFileSync(FILES.dev, toStatementsCsv(part(dev)));
  writeFileSync(FILES.test, toStatementsCsv(part(test)));
  const sha256 = (value) => createHash('sha256').update(value).digest('hex');
  writeFileSync(FILES.split, `${JSON.stringify({ synthetic: true, seed: SPLIT_SEED, statementsSha256: sha256(text), dev, test }, null, 1)}\n`);
  console.log(`development: ${dev.length} cases, ${part(dev).length} statements; test: ${test.length} cases, ${part(test).length} statements`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (err) { console.error(err.message); process.exit(1); }
}
