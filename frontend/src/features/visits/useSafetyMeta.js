// GET /api/meta/safety (Module 10): the safety items of every trade, their sources, the kinds of a report and the limits. Asked once and shared.
import { useEffect, useState } from 'react';
import API from '../../api';
import { apiError } from '../../utils/apiErrors';
import { onRetry } from '../app/connectivity';

let cache = null;
export const resetSafetyMetaCache = () => { cache = null; };
export function useSafetyMeta() {
  const [state, setState] = useState({ meta: cache, error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (cache) return undefined;
    let active = true;
    API.get('/meta/safety')
      .then(({ data }) => { cache = data; if (active) setState({ meta: data, error: null }); })
      .catch((err) => active && setState({ meta: null, error: apiError(err) }));
    return () => { active = false; };
  }, [attempt]);
  useEffect(() => (state.error ? onRetry(() => setAttempt((n) => n + 1)) : undefined), [state.error]);
  return state;
}
