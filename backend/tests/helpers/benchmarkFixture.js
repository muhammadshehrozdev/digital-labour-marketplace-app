// Module 6: a tiny benchmark-shaped CSV for the tests, with PLACEHOLDER texts only
// ("synthetic test text 1", ...). Never a job sentence and never a benchmark item.
import { COLUMNS } from '../../evaluation/job-analysis/dataset.js';

export const SCRIPTS4 = ['english', 'roman_urdu', 'urdu', 'mixed'];
export const BENCHMARK_COLUMNS = [...COLUMNS, 'situation', 'tags'];
export const HEADER = BENCHMARK_COLUMNS.join(',');
const pad = (n, w) => String(n).padStart(w, '0');
const field = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

// `classes` x `perClass` situations x 4 items (english, roman_urdu, urdu, mixed), ids and situations in order.
// cell(base) may change any column of one row.
export function fixtureRows({ classes = ['electrical_solar', 'plumbing_sanitary', 'none'], perClass = 5, cell = () => ({}) } = {}) {
  const rows = [];
  let item = 0;
  classes.forEach((category, ci) => {
    for (let s = 1; s <= perClass; s += 1) {
      const situation = `s-${pad(ci * perClass + s, 3)}`;
      for (const script of SCRIPTS4) {
        item += 1;
        const base = {
          id: `j-${pad(item, 4)}`, source: 'synthetic', prompt: 'general', script, text: `synthetic test text ${item}`,
          gold_category: category, gold_skills: '', gold_task_type: '', gold_city: '', gold_when: '', gold_time_slot: '',
          gold_budget_amount: '', gold_budget_unit: '', gold_urgent: 'no', situation, tags: '',
        };
        rows.push({ ...base, ...cell(base) });
      }
    }
  });
  return rows;
}

export const line = (r) => BENCHMARK_COLUMNS.map((c) => field(String(r[c] ?? ''))).join(',');
export const FIRST_LINE = '# SYNTHETIC BENCHMARK — test fixture (placeholder texts)';
export const benchmarkCsv = (rows, first = FIRST_LINE, second = '# fixture') => `${[first, second].filter(Boolean).join('\n')}\n${HEADER}\n${rows.map(line).join('\n')}${rows.length ? '\n' : ''}`;
