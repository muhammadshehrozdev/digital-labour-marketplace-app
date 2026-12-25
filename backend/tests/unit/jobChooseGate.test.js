// Module 6: choosing δ of the reject option on the DEVELOPMENT file
// only. Small fixtures with placeholder texts and made-up words; never a benchmark item.
import { describe, test, expect } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { benchmarkCsv, fixtureRows } from '../helpers/benchmarkFixture.js';
import {
  GATE_GRID, GATE_MAX_NONE_SHARE, GATE_FALLBACK, LIVE_PARAMS, chooseDelta, gateTable, runChooseGate, writeGateResults,
} from '../../evaluation/job-analysis/chooseGate.js';
import { loadJobDataset } from '../../evaluation/job-analysis/dataset.js';
import { FILLER_WORDS_VERSION } from '../../config/fillerWords.js';

const row = (delta, onNone) => ({ delta, suggestionsOnNone: onNone });

describe('the rule: the smallest δ with trades on at most 10% of the development "none" items', () => {
  test('the fixed grid, the 10% share, the fallback 3.0 and the live settings', () => {
    expect(GATE_GRID).toEqual([1.0, 1.5, 2.0, 2.5, 3.0]);
    expect(GATE_MAX_NONE_SHARE).toBe(0.1);
    expect(GATE_FALLBACK).toBe(3.0);
    expect(LIVE_PARAMS).toEqual({ alpha: 0.5, ngram: 2, minDf: 2 });
  });

  test('the smallest qualifying δ wins', () => {
    const rows = [row(1.0, 20), row(1.5, 9), row(2.0, 4), row(2.5, 2), row(3.0, 1)];
    expect(chooseDelta(rows, 48)).toMatchObject({ delta: 2.0, qualifying: [2.0, 2.5, 3.0] });
  });

  test('exactly 10% qualifies (4.8 of 48 -> 4 qualifies, 5 does not; 5 of 50 qualifies)', () => {
    expect(chooseDelta([row(1.0, 5), row(1.5, 4)], 48).delta).toBe(1.5);
    expect(chooseDelta([row(1.0, 5), row(1.5, 4)], 50).delta).toBe(1.0);
  });

  test('no qualifying δ -> 3.0, and the reason says so', () => {
    const c = chooseDelta([row(1.0, 30), row(1.5, 25), row(2.0, 20), row(2.5, 15), row(3.0, 10)], 48);
    expect(c).toMatchObject({ delta: 3.0, qualifying: [] });
    expect(c.reason).toMatch(/no δ qualifies/);
  });

  test('no "none" item at all: the rule cannot be applied', () => {
    expect(() => chooseDelta([row(1.0, 0)], 0)).toThrow('no "none" item');
  });
});

// 2 classes x 5 situations x 4 items: an electrical trade written with made-up words the word lists do not know, and
// "none" items of greetings. Every held-out item is predicted once, by a model trained on the other folds.
const ROWS = fixtureRows({
  classes: ['electrical_solar', 'none'],
  perClass: 5,
  cell: (b) => ({ text: b.gold_category === 'none' ? 'hello kya haal hai' : `qorb zint vlop ${b.script === 'urdu' ? 'hai' : 'karna'}` }),
});

function fixtureFile(name = 'dev.benchmark.csv', rows = ROWS) {
  const dir = mkdtempSync(join(tmpdir(), 'dlm-gate-'));
  const file = join(dir, name);
  writeFileSync(file, benchmarkCsv(rows));
  return { dir, file };
}

describe('the table: grouped 5 folds, retrained in each fold, every held-out item once', () => {
  const { file } = fixtureFile();
  const data = loadJobDataset(file);
  const table = gateTable(data.items);

  test('the counts of hybrid and of each δ; every item counted once', () => {
    expect(table.items).toBe(40);
    expect(table.noneItems).toBe(20);
    expect(table.rows.map((r) => r.delta)).toEqual(GATE_GRID);
    for (const r of [table.hybrid, ...table.rows]) {
      expect(r.correctTrade + r.wrongTrade + r.noTradeOnTradeItems).toBe(20);
      expect(r.suggestionsOnNone).toBe(0);
    }
    // the made-up trade words are strong evidence: every trade item keeps its suggestion at every δ
    expect(table.rows.every((r) => r.correctTrade === 20)).toBe(true);
    expect(table.hybrid.classifier).toMatchObject({ items: 40, onNone: 0, correct: 20, wrong: 0 });
  });

  test('deterministic: the same file gives the same table', () => {
    expect(gateTable(data.items)).toEqual(table);
  });
});

describe('runChooseGate refuses every file except the development file', () => {
  test('a benchmark file with another name (the test file, the whole benchmark)', () => {
    for (const name of ['test.benchmark.csv', 'job-benchmark-v1.csv']) {
      const { file } = fixtureFile(name);
      expect(() => runChooseGate({ file, expectSha256: null })).toThrow('only on the development file');
    }
  });

  test('a file that is not a benchmark (a plain synthetic file)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dlm-gate-'));
    const file = join(dir, 'dev.benchmark.csv');
    writeFileSync(file, benchmarkCsv(ROWS, '# SYNTHETIC test file', null));
    expect(() => runChooseGate({ file, expectSha256: null })).toThrow('synthetic benchmark');
  });

  test('a development file other than the one the live model was trained on (its SHA-256)', () => {
    const { file } = fixtureFile();
    expect(() => runChooseGate({ file, expectSha256: 'a'.repeat(64) })).toThrow('not the development file the live model was trained on');
  });

  test('the development file: the report (no text), the chosen δ, the filler list version, written as GATE-dev-<date>.json', () => {
    const { file, dir } = fixtureFile();
    const report = runChooseGate({ file, expectSha256: null });
    expect(report).toMatchObject({
      synthetic: true, benchmark: true, protocol: 'Protocol changes 7 c', grid: GATE_GRID, params: LIVE_PARAMS, folds: 5, seed: 20261124,
      fillerWords: { version: FILLER_WORDS_VERSION }, chosen: { delta: 1.0 },
      dataset: { file: 'dev.benchmark.csv', items: 40, itemsNone: 20 },
    });
    expect(report.warning).toMatch(/SYNTHETIC BENCHMARK/);
    expect(JSON.stringify(report)).not.toMatch(/qorb|hello kya/); // counts only, never a text
    const out = join(dir, 'results');
    const path = writeGateResults(report, out);
    expect(path).toMatch(/GATE-dev-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(readFileSync(path, 'utf8')).chosen.delta).toBe(1.0);
    // a second run the same day (after a change of the filler list) keeps the first one in its history
    const again = writeGateResults({ ...report, note: 'filler list v2' }, out);
    const saved = JSON.parse(readFileSync(again, 'utf8'));
    expect(saved.history).toHaveLength(1);
    expect(saved.history[0]).toMatchObject({ chosen: { delta: 1.0 }, fillerWords: { version: FILLER_WORDS_VERSION } });
    expect(existsSync(path)).toBe(true);
  });
});
