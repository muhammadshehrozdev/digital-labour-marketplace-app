// Where the trade of a SAVED job's analysis came from: the word lists ("rules") or the classifier
// ("nb"), so "What the app understood" can show a classifier trade as "Maybe: …". The stored analysis keeps the trade
// but not its source, and the API stays as it is. A job checked with the word lists only (method "rules") needs no
// question. Otherwise the saved words are checked once more with POST /api/job-requests/analyze (nothing is saved),
// and the answer counts only when the analyzer, taxonomy, word-list and model versions and the trade are the stored
// ones: the analyzer is pure, so it is then the same answer as at save time. Anything else (other versions, an error)
// gives null: unknown, and the trade is shown as before.
// A classifier trade without one meaningful word was never shown to the customer (no hint
// without a real reason): its source is "nb_hidden", and the table says so.
import { useEffect, useState } from 'react';
import API from '../../api';
import { meaningfulWords } from './displayWords';

const VERSION_KEYS = ['analyzer', 'taxonomy', 'phrases', 'model'];
const sameVersions = (a, b) => VERSION_KEYS.every((k) => (a?.[k] ?? null) === (b?.[k] ?? null));

// PURE. analysis: the job's stored analysis; answer: the analyzer's answer for the saved words (or null).
export function savedTradeSource(analysis, answer) {
  if (!analysis?.suggested?.category) return null;
  if (analysis.method === 'rules') return 'rules';
  if (!answer || !sameVersions(answer.versions, analysis.versions)) return null;
  // Since the gated hybrid is live, a job saved with the plain hybrid is checked again by the gated
  // one. The gate only takes away classifier trades, never a word-list trade, so "no trade" now means the saved trade
  // came from the classifier ("nb"; whether the customer saw it as a hint is unknown: the saved analysis keeps no words).
  // Any other change of method: unknown.
  const olderHybrid = analysis.method === 'hybrid' && answer.method === 'hybrid_gated';
  if (answer.method !== analysis.method && !olderHybrid) return null;
  if (olderHybrid && !answer.category?.suggested) return 'nb';
  if (answer.category?.suggested !== analysis.suggested.category) return null;
  const source = answer.category.source ?? null;
  return source === 'nb' && !meaningfulWords(answer.category.words).length ? 'nb_hidden' : source;
}

const needsCheck = (job) => Boolean(job?.analysis?.suggested?.category && job.analysis.method !== 'rules' && job.description);

export function useSavedTradeSource(job) {
  const [answer, setAnswer] = useState({ key: null, data: null });
  const key = needsCheck(job) ? JSON.stringify([job._id, job.version, job.description]) : null;
  useEffect(() => {
    if (!key) return undefined;
    let active = true;
    const [, , text] = JSON.parse(key);
    API.post('/job-requests/analyze', { text })
      .then(({ data }) => active && setAnswer({ key, data }))
      .catch(() => active && setAnswer({ key, data: null }));
    return () => {
      active = false;
    };
  }, [key]);
  return savedTradeSource(job?.analysis, answer.key === key ? answer.data : null);
}
