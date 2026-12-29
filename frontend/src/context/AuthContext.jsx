// Holds the logged-in user for the whole app. On start it asks the server who is logged
// in (GET /api/auth/session: { user } or { user: null }, never a 401 for visitors) — the login
// itself lives in an HttpOnly cookie the page cannot read.
// Note: this is for display only. The server checks the role on every request.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import API, { setUnauthorizedHandler } from '../api';
import { onRetry } from '../features/app/connectivity';
import { clearSavedJobs } from '../features/visits/savedJobs';
import { readQueue } from '../features/visits/visitQueue';
import { noAnswer } from '../utils/apiErrors';
import { AuthContext } from './auth';

export function AuthProvider({ children }) {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  // A message key for the Login page, e.g. auth.sessionEnded (translated where it is shown).
  const [notice, setNotice] = useState('');
  // Module 10: the session question got no answer (no internet): the guards may show the jobs that this phone has saved.
  const [unreachable, setUnreachable] = useState(false);

  useEffect(() => {
    let active = true;
    const ask = () => API.get('/auth/session')
      .then(({ data }) => { if (active) { setUser(data?.user ?? null); setUnreachable(false); } })
      .catch((err) => { if (active) { setUser(null); setUnreachable(noAnswer(err)); } })
      .finally(() => active && setLoading(false));
    ask();
    if (!unreachable) return () => { active = false; };
    const off = onRetry(ask); // the connection is back: ask once more who is logged in
    return () => { active = false; off(); };
  }, [unreachable]);

  // Session expired or ended on the server -> back to login with a message.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setNotice('auth.sessionEnded');
      setUser(null);
      navigate('/login', { replace: true });
    });
    return () => setUnauthorizedHandler(null);
  }, [navigate]);

  const login = useCallback(async (email, password) => {
    const { data } = await API.post('/auth/login', { email, password });
    setNotice('');
    setUser(data);
    return data;
  }, []);

  const register = useCallback(async (form) => {
    const { data } = await API.post('/auth/register', form);
    setUser(data);
    return data;
  }, []);

  const logout = useCallback(async () => {
    try {
      await API.post('/auth/logout');
    } finally {
      clearSavedJobs();
      setNotice(user && readQueue(user._id).some((e) => !e.refused) ? 'visits.queue.logout' : '');
      setUser(null);
    }
  }, [user]);

  const updateUser = useCallback((changes) => setUser((u) => (u ? { ...u, ...changes } : u)), []);

  // The 8-hour login has ended (SessionWatch): back to Log in with a message. The cookie has
  // expired by itself; asking for the session removes it from the browser too.
  const expire = useCallback(() => {
    API.get('/auth/session').catch(() => {});
    setNotice('auth.sessionEnded');
    setUser(null);
    navigate('/login', { replace: true });
  }, [navigate]);

  const value = useMemo(
    () => ({ user, loading, unreachable, notice, login, register, logout, updateUser, expire }),
    [user, loading, unreachable, notice, login, register, logout, updateUser, expire]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
