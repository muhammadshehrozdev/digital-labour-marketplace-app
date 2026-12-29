// Sends what waits in this phone: when the app opens, after a login, and when the connection is back. Shows what waits and what was refused, on
// every page of the worker until he has read it. (The timer only looks into this list; it never reads a place.)
import { useEffect, useRef } from 'react';
import { CloudUpload } from 'lucide-react';
import { Alert, Button, useToast } from '../../components/ui';
import { useAuth } from '../../context/auth';
import { useT } from '../../i18n';
import { onRetry, subscribeConnectivity } from '../app/connectivity';
import { clearSavedJobs, savedJobs } from './savedJobs';
import { clock, clockAndDay } from './visitText';
import { forget, sendWaiting, setQueueOwner, tidyPhone, useVisitQueue } from './visitQueue';
import styles from './Visits.module.css';

const AGAIN_MS = 60 * 1000;
const isEnd = (e) => e.kind === 'day-end';

export function QueueNotices({ userId }) {
  const { t, te, formatDate } = useT();
  const queue = useVisitQueue(userId);
  if (queue.length === 0) return null;
  return (
    <div className={styles.notices} data-testid="visit-queue">
      {queue.map((e) => (e.refused ? (
        <Alert key={e.clientId} tone="danger" title={t(isEnd(e) ? 'visits.queue.refusedEnd' : 'visits.queue.refused', { time: clockAndDay(formatDate, e.pressedAt), code: e.bookingCode })} action={<Button size="sm" variant="secondary" onClick={() => forget(userId, e.clientId)}>{t('visits.queue.ok')}</Button>}>{te(e.refused)}</Alert>
      ) : (
        <p key={e.clientId} className={styles.notice} role="status"><CloudUpload size={18} aria-hidden="true" /> {t(isEnd(e) ? 'visits.queue.waitingEnd' : 'visits.queue.waiting', { time: clock(formatDate, e.pressedAt) })}</p>
      )))}
    </div>
  );
}

// Opened without internet, "I have arrived" was kept, and now nobody is logged in any more (a login ends after eight hours): only the worker can
// send it, so the page says it. After "Log out" the saved jobs are gone and the login page says it once (AuthContext).
function WaitsForLogin() {
  const { t } = useT();
  const waiting = useVisitQueue(savedJobs()?.userId ?? null).some((e) => !e.refused);
  if (!waiting) return null;
  return <div className={styles.notices} data-testid="queue-login"><Alert tone="warning" action={<Button to="/login" size="sm">{t('header.login')}</Button>}>{t('visits.queue.logout')}</Alert></div>;
}

export default function QueueSender() {
  const { user, loading, unreachable } = useAuth();
  const { t, formatDate } = useT();
  const toast = useToast();
  const userId = user?.role === 'worker' ? user._id : null;
  const waiting = useVisitQueue(userId).some((e) => !e.refused);
  const tell = useRef(null);
  const told = useRef(new Set()); // two calls at the same moment get the same answer: it is said once
  useEffect(() => {
    tell.current = (e) => toast.show({ tone: 'success', title: t(isEnd(e) ? 'visits.queue.sentEnd' : 'visits.queue.sent', { time: clock(formatDate, e.pressedAt) }) });
  });
  useEffect(() => tidyPhone(), []);
  useEffect(() => {
    if (user && savedJobs() && savedJobs().userId !== user._id) clearSavedJobs(); // another person on the same phone
  }, [user]);
  useEffect(() => {
    setQueueOwner(userId);
    return () => setQueueOwner(null);
  }, [userId]);
  useEffect(() => {
    if (!userId || !waiting) return undefined;
    const go = () => sendWaiting(userId).then((sent) => sent.filter((e) => !told.current.has(e.clientId)).forEach((e) => { told.current.add(e.clientId); tell.current(e); }));
    go();
    const offs = [onRetry(go), subscribeConnectivity((s) => { if (s.online && !s.serverDown) go(); })];
    const timer = setInterval(go, AGAIN_MS);
    return () => { offs.forEach((off) => off()); clearInterval(timer); };
  }, [userId, waiting]);
  if (!user && !loading && !unreachable) return <WaitsForLogin />;
  return userId ? <QueueNotices userId={userId} /> : null;
}
