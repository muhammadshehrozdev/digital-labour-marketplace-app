// Module 6: loads and checks the SYNTHETIC check set of
// irrelevant descriptions, benchmark/irrelevant-check-v1.csv. PURE checks; no import of the analyzer, the word lists or
// the taxonomy (a test reads this file), so the set can be checked without running anything that it measures.
//
// Format: the first line starts with CHECK_SET_MARK; then the header id,script,kind,text; ids ic-001, ic-002, …
// The set: 4 scripts × 5 kinds × 10 texts = 200; ids and texts unique; no text equal to a benchmark text (after a light
// normalisation: one Unicode form, lower case, punctuation and spaces folded).
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import { parseCsv } from '../skill-extraction/dataset.js';
import { normalizeText } from '../../services/skillExtractor/normalize.js';

export const CHECK_SET_MARK = '# SYNTHETIC CHECK SET';
export const CHECK_COLUMNS = Object.freeze(['id', 'script', 'kind', 'text']);
export const CHECK_SCRIPTS = Object.freeze(['english', 'roman_urdu', 'urdu', 'mixed']);
export const CHECK_KINDS = Object.freeze(['greeting', 'personal', 'question', 'other_service', 'gibberish']);
export const CHECK_PER_CELL = 10;
const ID = /^ic-\d{3}$/;

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const fold = (text) => normalizeText(String(text ?? '')).replace(/\s+/g, ' ').trim();

export function loadCheckSet(path) {
  const content = readFileSync(path, 'utf8');
  const text = content.replace(/^﻿/, '');
  const lines = text.split(/\r?\n/);
  if (!(lines[0] ?? '').startsWith(CHECK_SET_MARK)) throw new Error(`The check set's first line must start with "${CHECK_SET_MARK}"`);
  const [header, ...rows] = parseCsv(lines.filter((l) => !l.startsWith('#')).join('\n'));
  if (!header || CHECK_COLUMNS.some((c, i) => header[i] !== c)) throw new Error(`The check set's header must be ${CHECK_COLUMNS.join(',')}`);
  const items = rows.filter((r) => r.some((f) => f !== '')).map((r, i) => {
    const [id, script, kind, value] = r;
    if (!ID.test(id ?? '')) throw new Error(`Line ${i + 3}: id must look like ic-001 (found "${id}")`);
    if (!CHECK_SCRIPTS.includes(script)) throw new Error(`Item ${id}: script must be one of ${CHECK_SCRIPTS.join(', ')}`);
    if (!CHECK_KINDS.includes(kind)) throw new Error(`Item ${id}: kind must be one of ${CHECK_KINDS.join(', ')} (found "${kind}")`);
    if (!String(value ?? '').trim()) throw new Error(`Item ${id}: text is empty`);
    return { id, script, kind, text: value };
  });
  return { items, sha256: sha256(content), synthetic: true, file: basename(path) };
}

// The design checks. benchmarkTexts: every text of the benchmark (the texts are compared, never printed).
export function checkCheckSet(items, { benchmarkTexts = [] } = {}) {
  const total = CHECK_SCRIPTS.length * CHECK_KINDS.length * CHECK_PER_CELL;
  if (items.length !== total) throw new Error(`The check set must have ${total} rows (found ${items.length})`);
  const seen = { id: new Set(), text: new Set() };
  for (const it of items) {
    if (seen.id.has(it.id)) throw new Error(`Item ${it.id}: the id is written twice`);
    if (seen.text.has(it.text)) throw new Error(`Item ${it.id}: the same text is written twice`);
    seen.id.add(it.id);
    seen.text.add(it.text);
  }
  for (const script of CHECK_SCRIPTS) {
    for (const kind of CHECK_KINDS) {
      const n = items.filter((it) => it.script === script && it.kind === kind).length;
      if (n !== CHECK_PER_CELL) throw new Error(`The check set needs ${CHECK_PER_CELL} texts of kind ${kind} in ${script} (found ${n})`);
    }
  }
  const bench = new Set(benchmarkTexts.map(fold).filter(Boolean));
  const copies = items.filter((it) => bench.has(fold(it.text)));
  if (copies.length) throw new Error(`Item ${copies[0].id}: the text is a benchmark text`);
  return { rows: items.length, cells: CHECK_SCRIPTS.length * CHECK_KINDS.length, perCell: CHECK_PER_CELL, benchmarkTexts: copies.length };
}
