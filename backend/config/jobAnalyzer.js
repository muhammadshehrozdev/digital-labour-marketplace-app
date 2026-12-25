// Module 6: which job analyzer the live API uses, and the names of the methods.
//
// The live method is a HYBRID, switched on only after the one benchmark test run
// (evaluation/job-analysis/results/BENCHMARK-2026-12-03-4721b39e.json). The word lists give the trade when they find one; the naive Bayes classifier suggests a trade only when they give none, and the customer still chooses.
//
// The model is config/jobModel.generated.js (written by `npm run jobs:train -- --format js` from the development file
// of the SYNTHETIC BENCHMARK; modelId a6f9922d0660, the same model as evaluation/job-analysis/models/category.json).
// It is imported STATICALLY so Vercel bundles it (a JSON file read with fs at runtime would not be bundled).
//
// services/jobAnalyzer/live.js refuses a model trained on plain synthetic data in production (it falls back to the
// rules). A model trained on the development file of the synthetic benchmark (trainedOn.benchmark = true) is accepted
// in production only because ALLOW_BENCHMARK_MODEL below is true.
import LIVE_MODEL_FILE from './jobModel.generated.js';

export const ANALYZER_VERSION = 'job-rules-1';
export const METHODS = Object.freeze(['rules', 'nb', 'hybrid', 'hybrid_gated']);
export const METHOD_NAMES = Object.freeze({
  rules: 'rule-based word lists',
  nb: 'naive Bayes classifier: a simple word-count model trained on example job descriptions prepared for this project',
  hybrid: 'rule-based word lists first; the naive Bayes classifier only when the word lists give no trade',
  hybrid_gated: 'rule-based word lists first; the naive Bayes classifier only when the word lists give no trade and the text has clear words for that trade',
});

// δ of the classifier's reject option in the method hybrid_gated
// (services/jobAnalyzer/naiveBayes.js, `minEvidence`): the classifier may suggest trade c only if the text has a
// content word or word pair f with log P(f | c) - log P(f | none) >= δ.
// Chosen by `npm run jobs:choose-gate` on the DEVELOPMENT file only, by the fixed rule (the smallest δ of
// 1.0, 1.5, 2.0, 2.5, 3.0 with trades on at most 10% of the development "none" items): see
// evaluation/job-analysis/results/GATE-dev-2026-12-04.json (δ 2.0: 3 of the 48 "none" items). Never changed after a
// test-file or check-set number was seen (tests/unit/jobGateLive.test.js checks it equals that file's choice).
export const NB_MIN_EVIDENCE = 2.0;

// The hybrid with the classifier's reject option is live, decided
// before the exploratory run and whatever its numbers. Older job requests keep the method they were saved with.
export const LIVE_METHOD = 'hybrid_gated';
export const LIVE_MODEL = LIVE_MODEL_FILE;
export const ALLOW_BENCHMARK_MODEL = true;
