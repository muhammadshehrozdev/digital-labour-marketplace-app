// Module 6: where evaluation files may be written. PURE paths, no import of the analyzer: used by
// split.js and by the benchmark tools, which must never import the analyzer or the word lists.
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, '..', '..', '..');

const inside = (root, folder) => {
  const rel = relative(root, resolve(folder));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
};
export const insideRepo = (folder) => inside(REPO_ROOT, folder);
// The Git-ignored working folder for data files (.gitignore: backend/evaluation/job-analysis/data/).
export const DATA_DIR = join(HERE, 'data');
export const insideDataFolder = (folder) => inside(DATA_DIR, folder);
// Where a benchmark's working files may go: outside the project, or inside the ignored data folder.
export function checkBenchmarkOutDir(folder, what = 'benchmark files') {
  if (insideRepo(folder) && !insideDataFolder(folder)) {
    throw new Error(`The output folder is inside the project. Write the ${what} outside the project folder or into backend/evaluation/job-analysis/data/ (ignored by Git).`);
  }
}
export const BENCHMARK_SPLIT_WARNING = 'SYNTHETIC BENCHMARK: a synthetic dataset prepared for this project (not collected from people); split by situation.';
