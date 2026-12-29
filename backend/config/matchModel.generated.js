// Written by npm run match:train (Module 7; evaluation/matching/train.js). Do not edit: the modelId would no longer match.
// A logistic regression trained on SIMULATED jobs only. Imported statically, so it is always deployed.
export default Object.freeze({
  "method": "match-logistic-1",
  "modelId": "3bfddb8ce2c1",
  "label": "Trained on SIMULATED jobs only. The weights say nothing about real customers.",
  "weights": {
    "skill": 1.065614,
    "evidence": 0.287681,
    "history": 0.15,
    "experience": 0.448694,
    "reputation": 1.248141,
    "reliability": 0.32219,
    "location": 0.180459,
    "availability": 2.102134,
    "identity": 0.15
  },
  "intercept": -5.092465,
  "training": {
    "firstSeed": 20280101,
    "jobs": 20000,
    "l2": 0.001,
    "learningRate": 2,
    "steps": 3000,
    "minWeight": 0.15,
    "stableWithin": 0.01,
    "lastSeed": 20280434,
    "world": "base",
    "jobsPerSeed": 60,
    "goodJobs": 6631
  }
});
