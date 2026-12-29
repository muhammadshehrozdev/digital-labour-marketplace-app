// GET /api/meta/cases (Module 9): the cards of every kind of case, which claims carry an amount, and the limits. Asked once and shared.
import { useCallback, useEffect, useState } from 'react';
import API from '../../api';
import { apiError } from '../../utils/apiErrors';

let cache = null;
let pending = null;
export function resetCaseOptionsCache() {
  cache = null;
  pending = null;
}

// { options, error, retry }: for a page that cannot go on without them
export function useCaseOptionsQuery() {
  const [options, setOptions] = useState(cache);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (cache) return undefined;
    let active = true;
    pending ??= API.get('/meta/cases').then(({ data }) => { cache = data; return data; }).finally(() => { pending = null; });
    pending.then((data) => active && setOptions(data)).catch((err) => active && setError(apiError(err)));
    return () => {
      active = false;
    };
  }, [attempt]);
  const retry = useCallback(() => { setError(null); setAttempt((n) => n + 1); }, []);
  return { options, error, retry };
}
export const useCaseOptions = () => useCaseOptionsQuery().options;
