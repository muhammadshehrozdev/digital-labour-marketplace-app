// Module 6: the one-time stratified split of the labelled dataset (7.5, protocol step 3).
// Run in ./backend:  npm run jobs:split -- --file <all.csv> --out-dir <folder outside the project>
//
// Writes <out-dir>/dev.csv and <out-dir>/test.csv, and results/split-<date>-<sha8>.json with ids and SHA-256 values
// only (no text; commit it). For a non-synthetic file the output folder must be OUTSIDE the Git work tree (the
// protocol keeps the test file out of the project until the one test run). A synthetic file may be split anywhere;
// its record is named results/SYNTHETIC-split-... (Git ignores those).
// A BENCHMARK file (first line "# SYNTHETIC BENCHMARK") is split by
// situation into dev.benchmark.csv and test.benchmark.csv, OUTSIDE the project or inside
// backend/evaluation/job-analysis/data/ (ignored by Git); its record results/BENCHMARK-split-<date>-<sha8>.json is
// committed (ids and hashes only).
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadJobDataset, toCsv } from './dataset.js';
import { stratifiedSplit } from './cv.js';
import { SEED } from './metrics.js';
import { BENCHMARK_SPLIT_WARNING, DATA_DIR, REPO_ROOT, checkBenchmarkOutDir, insideDataFolder, insideRepo } from './folders.js';

export { BENCHMARK_SPLIT_WARNING, DATA_DIR, REPO_ROOT, checkBenchmarkOutDir, insideDataFolder, insideRepo };

const HERE = dirname(fileURLToPath(import.meta.url));
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

export function runSplit({ file, outDir, resultsDir = join(HERE, 'results'), date = new Date() }) {
  const data = loadJobDataset(file);
  const benchmark = data.kind === 'benchmark';
  const synthetic = data.synthetic || /synthetic/i.test(basename(file));
  if (benchmark) checkBenchmarkOutDir(outDir, 'benchmark dev and test files');
  else if (insideRepo(outDir) && !/synthetic/i.test(basename(file))) {
    throw new Error('The output folder is inside the project. Real dev and test files must be written OUTSIDE the project folder.');
  }
  const split = stratifiedSplit(data.items);
  const rowsById = new Map(data.items.map((it, i) => [it.id, data.rows[i]]));
  const write = (name, ids, situations) => {
    const content = toCsv({ comments: data.comments, header: data.header, rows: ids.map((id) => rowsById.get(id)) });
    const path = join(outDir, name);
    writeFileSync(path, content);
    return { file: name, sha256: sha256(readFileSync(path, 'utf8')), items: ids.length, ...(situations ? { situations } : {}), ids };
  };
  mkdirSync(outDir, { recursive: true });
  const names = benchmark ? ['dev.benchmark.csv', 'test.benchmark.csv'] : synthetic ? ['dev.synthetic.csv', 'test.synthetic.csv'] : ['dev.csv', 'test.csv'];
  const dev = write(names[0], split.dev, split.devSituations);
  const test = write(names[1], split.test, split.testSituations);
  const record = {
    synthetic,
    ...(benchmark ? { benchmark: true } : {}),
    warning: benchmark ? BENCHMARK_SPLIT_WARNING : synthetic ? 'SYNTHETIC DATA: this split only tests the script.' : null,
    date: date.toISOString(),
    seed: SEED,
    devShare: split.devShare,
    ...(split.groupedBy ? { groupedBy: split.groupedBy } : {}),
    input: { file: data.file, sha256: data.sha256, items: data.items.length },
    strata: split.strata,
    dev,
    test,
  };
  mkdirSync(resultsDir, { recursive: true });
  const prefix = benchmark ? 'BENCHMARK-' : synthetic ? 'SYNTHETIC-' : '';
  const recordPath = join(resultsDir, `${prefix}split-${record.date.slice(0, 10)}-${data.sha256.slice(0, 8)}.json`);
  writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`);
  return { record, recordPath, devPath: join(outDir, dev.file), testPath: join(outDir, test.file) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i === -1 ? undefined : process.argv[i + 1]; };
  if (!arg('file') || !arg('out-dir')) {
    console.error('Usage: npm run jobs:split -- --file <all.csv> --out-dir <folder outside the project (a benchmark: or inside evaluation/job-analysis/data/)>');
    process.exit(1);
  }
  try {
    const { record, recordPath, devPath, testPath } = runSplit({ file: arg('file'), outDir: arg('out-dir') });
    if (record.synthetic) console.log(`\n*** ${record.warning} ***\n`);
    console.log(`Split of ${record.input.file} (${record.input.items} items, sha256 ${record.input.sha256.slice(0, 12)}…), seed ${record.seed}`);
    if (record.groupedBy) console.log(`Grouped by ${record.groupedBy}: the items of a situation always stay together`);
    for (const [name, s] of Object.entries(record.strata)) {
      const groups = s.situations === undefined ? '' : ` (situations ${s.situations} -> dev ${s.devSituations}, test ${s.testSituations})`;
      console.log(`  ${name.padEnd(22)} ${String(s.items).padStart(3)} items -> dev ${s.dev}, test ${s.test}${groups}`);
    }
    console.log(`Development: ${devPath} (${record.dev.items})\nTest:        ${testPath} (${record.test.items})\nRecord:      ${recordPath}`);
  } catch (err) {
    console.error(`Split failed: ${err.message}`);
    process.exit(1);
  }
}
