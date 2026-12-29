// The website's comparison (services/dispute/compare.js) against the expected results that the writer gave by hand.
// Run in .\backend:  npm run claims:check-gold
// It reads the cases, their facts and their claims, and no text. A difference is a mistake in the labels or in the code.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareClaim } from '../../services/dispute/compare.js';
import { FILES, PEOPLE } from './dataset.js';

export function goldDifferences(cases) {
  const differences = [];
  let claims = 0;
  for (const s of cases) for (const by of PEOPLE) for (const c of s.people[by].claims) {
    claims += 1;
    const { result, why } = compareClaim(c, by, s.facts);
    if (result !== c.result) differences.push({ id: s.id, by, kind: c.kind, expected: c.result, got: result, why });
  }
  return { claims, differences };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { claims, differences } = goldDifferences(JSON.parse(readFileSync(FILES.situations, 'utf8')).situations);
  for (const d of differences) console.log(`${d.id} ${d.by} ${d.kind}: expected ${d.expected}, the code says ${d.got} (${d.why})`);
  console.log(`${claims} claims compared, ${differences.length} differences`);
  if (differences.length) process.exitCode = 1;
}
