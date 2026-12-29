// Module 7: the score is a weighted sum, so every reason is a real part of the calculation. PURE.
//   score            = sum of w_k * x_k
//   contribution c_k = w_k * (x_k - mean of x_k over the listed workers)
// The contributions of a worker add up exactly to its score minus the mean score.
import { EFFECT_LIMITS, MATCH_FACTORS } from '../../config/matching.js';

// The mean of equal numbers can differ from them by a rounding rest of about 1e-17: that is no difference.
const ROUNDING = 1e-12;

export const sumOfWeights = (weights) => MATCH_FACTORS.reduce((sum, k) => sum + weights[k], 0);
export const weightedScore = (weights, values) => MATCH_FACTORS.reduce((sum, k) => sum + weights[k] * values[k], 0);
export const factorMeans = (list) => Object.fromEntries(MATCH_FACTORS.map((k) => [k, list.length ? list.reduce((sum, v) => sum + v[k], 0) / list.length : 0]));

export function contributionsOf(weights, values, means) {
  return Object.fromEntries(MATCH_FACTORS.map((k) => {
    const difference = values[k] - means[k];
    return [k, Math.abs(difference) < ROUNDING ? 0 : weights[k] * difference];
  }));
}

// weightSum: the sum of the weights, so the words mean the same for both sets of weights.
export function effectWord(contribution, weightSum) {
  const share = contribution / weightSum;
  const reaches = (limit) => share >= limit - ROUNDING;
  if (reaches(EFFECT_LIMITS.A_LOT)) return 'raises_a_lot';
  if (reaches(EFFECT_LIMITS.SOME)) return 'raises';
  if (share <= -EFFECT_LIMITS.SOME + ROUNDING) return 'lowers';
  return 'little';
}
