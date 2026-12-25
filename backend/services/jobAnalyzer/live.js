// Module 6: which analyzer the live API runs: the gated hybrid with the model trained on the synthetic benchmark's development file (config/jobAnalyzer.js).
// A model trained on SYNTHETIC data is refused in production: the server falls back to the rules and logs one line
// (never any text). A missing or broken model also falls back to the rules.
// A model trained on the synthetic BENCHMARK's development file
// (trainedOn.benchmark = true) is accepted in production only when ALLOW_BENCHMARK_MODEL is true; otherwise it is
// refused with its own fallback reason, benchmark_model_not_allowed. Outside production every valid model is used.
// The gated hybrid needs δ and a model with the class "none"; without them it falls back to the rules
// (gate_not_ready) here, once, instead of failing on every request.
import { ALLOW_BENCHMARK_MODEL, LIVE_METHOD, LIVE_MODEL, NB_MIN_EVIDENCE } from '../../config/jobAnalyzer.js';
import { analyzeJob } from './index.js';
import { checkModel } from './naiveBayes.js';

const RULES = Object.freeze({ method: 'rules', model: null });

export function chooseLiveAnalyzer({ method = LIVE_METHOD, model = LIVE_MODEL, env = process.env.NODE_ENV, allowBenchmark = ALLOW_BENCHMARK_MODEL, minEvidence = NB_MIN_EVIDENCE, log = console.warn } = {}) {
  if (method === 'rules') return { ...RULES, fallback: null };
  if (!model) {
    log(`Job analyzer: method "${method}" has no model; using the rule-based word lists.`);
    return { ...RULES, fallback: 'no_model' };
  }
  try {
    checkModel(model);
  } catch {
    log(`Job analyzer: the model for method "${method}" is not valid; using the rule-based word lists.`);
    return { ...RULES, fallback: 'invalid_model' };
  }
  if (env === 'production' && model.trainedOn?.benchmark === true && allowBenchmark !== true) {
    log(`Job analyzer: model ${model.modelId} was trained on the synthetic benchmark and the benchmark switch is off; using the rule-based word lists.`);
    return { ...RULES, fallback: 'benchmark_model_not_allowed' };
  }
  if (env === 'production' && model.trainedOn?.benchmark !== true && model.trainedOn?.synthetic === true) {
    log(`Job analyzer: model ${model.modelId} was trained on synthetic data and is refused in production; using the rule-based word lists.`);
    return { ...RULES, fallback: 'synthetic_model' };
  }
  if (method === 'hybrid_gated' && (!Number.isFinite(minEvidence) || !model.labels.includes('none'))) {
    log(`Job analyzer: the method "${method}" needs a delta and a model with the class "none"; using the rule-based word lists.`);
    return { ...RULES, fallback: 'gate_not_ready' };
  }
  return { method, model, fallback: null };
}

// What the API may say about the model's training data: a word, never a file name or a hash.
export function trainedOnSummary(model) {
  if (!model) return null;
  if (model.trainedOn?.benchmark === true) return 'synthetic_benchmark';
  return model.trainedOn?.synthetic === true ? 'synthetic' : 'labelled_data';
}

let chosen = null;
export const liveAnalyzer = () => (chosen ??= chooseLiveAnalyzer());

// The analysis the API returns and saves: the live method, the server's clock.
export const analyzeLive = (text, now) => {
  const { method, model } = liveAnalyzer();
  return analyzeJob(text, { now, method, model });
};
