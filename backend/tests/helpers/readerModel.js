// A tiny model of the second reader for the tests, made by hand: { kind: { feature: weight } }. Not a trained model.
import { CLAIM_KINDS } from '../../config/claims.js';
import { READER_FORMAT, READER_KIND, SCALE, readerModelIdOf } from '../../services/dispute/claims/secondReader.js';

export function handMade(weights, { threshold = 0.6, bias = -2, set = 'pairs', known = null } = {}) {
  const vocab = [...new Set(Object.values(weights).flatMap(Object.keys))].sort();
  const model = {
    kind: READER_KIND, formatVersion: READER_FORMAT, set, threshold, params: {}, vocab, idf: vocab.map(() => SCALE),
    known: known ?? [...new Set(vocab.flatMap((f) => (f.startsWith('w:') ? [f.slice(2)] : [])))].filter((w) => w !== '#').sort(),
    bias: Object.fromEntries(CLAIM_KINDS.map((k) => [k, bias * SCALE])),
    weights: Object.fromEntries(CLAIM_KINDS.map((k) => {
      let at = 0;
      return [k, Object.entries(weights[k] ?? {}).map(([f, w]) => [vocab.indexOf(f), w]).sort((a, b) => a[0] - b[0]).flatMap(([i, w]) => { const step = i - at; at = i; return [step, w * SCALE]; })];
    })),
    trainedOn: { synthetic: true },
  };
  return { ...model, modelId: readerModelIdOf(model) };
}
