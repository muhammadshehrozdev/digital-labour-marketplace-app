// Module 7: the committed trained model and the two methods (config/matching.js).
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import GENERATED from '../../config/matchModel.generated.js';
import { FORMULA_WEIGHTS, LIVE_MATCH_METHOD, MATCH_FACTORS, MATCH_METHODS, liveMatchMethod } from '../../config/matching.js';
import { FROZEN, TRAINING } from '../../evaluation/matching/config.js';
import { decide, loadTestReport } from '../../evaluation/matching/decide.js';
import { MODEL_JS, MODEL_JSON, modelIdOf, moduleText, trainModel } from '../../evaluation/matching/train.js';

describe('the trained model', () => {
  const json = JSON.parse(readFileSync(MODEL_JSON, 'utf8'));

  test('both files hold the same model, and the id is the hash of its weights', () => {
    expect(GENERATED).toEqual(json);
    expect(readFileSync(MODEL_JS, 'utf8')).toBe(moduleText(json));
    expect(modelIdOf(json.weights)).toBe(json.modelId);
    expect(Object.keys(json.weights)).toEqual([...MATCH_FACTORS]);
  });

  test('every weight is at the floor or above; the settings are the protocol’s; it says that it is simulated', () => {
    for (const w of Object.values(json.weights)) expect(w).toBeGreaterThanOrEqual(0.15);
    expect(json.training).toMatchObject({ ...TRAINING, lastSeed: 20280434, world: 'base' });
    expect(json.label).toMatch(/SIMULATED/);
  });

  test('training again gives the same model', () => {
    expect(trainModel()).toEqual(json);
  }, 120000);

  test('the frozen model is this model', () => {
    expect(FROZEN).toEqual({ modelId: json.modelId, on: '2026-12-26' });
  });
});

describe('the two methods', () => {
  test('ids, kinds and weights; exactly one is live', () => {
    expect(Object.keys(MATCH_METHODS)).toEqual(['match-formula-1', 'match-logistic-1']);
    expect(MATCH_METHODS['match-formula-1']).toMatchObject({ kind: 'formula', modelId: null, weights: FORMULA_WEIGHTS });
    expect(MATCH_METHODS['match-logistic-1']).toMatchObject({ kind: 'trained', modelId: GENERATED.modelId, weights: GENERATED.weights });
    expect(liveMatchMethod()).toBe(MATCH_METHODS[LIVE_MATCH_METHOD]);
  });

  // The committed file of the one test run decides, by the rule written before it. Nobody switches by hand.
  test('the live method is the one the rule gives for the committed test run', () => {
    const { report } = loadTestReport();
    expect(liveMatchMethod().kind).toBe(decide(report).live);
    expect(report.trainedModelId).toBe(GENERATED.modelId);
  });
});
