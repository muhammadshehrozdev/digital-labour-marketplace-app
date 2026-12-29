// The worker's arrival on one booking: "I have arrived", the open day with "Finished for today", and the days. Not there for a booking from
// before Module 10. compact: on the card in "My jobs", without the list of days.
import { useState } from 'react';
import { Clock, KeyRound, ListChecks, MapPinCheck, Moon } from 'lucide-react';
import { Alert, Button, ConfirmDialog, useToast } from '../../components/ui';
import { useAuth } from '../../context/auth';
import { useT } from '../../i18n';
import { apiError } from '../../utils/apiErrors';
import DaysList from './DaysList';
import { arrivePath, clock, newClientId } from './visitText';
import { sendOrKeep } from './visitQueue';
import styles from './Visits.module.css';

// "Finished for today", also without internet. onDone(booking | null)
export function EndDay({ booking: b, userId, onDone, keepOnly }) {
  const { t, te } = useT();
  const toast = useToast();
  const [press, setPress] = useState(null); // one press = one id, also when it is sent again
  const [busy, setBusy] = useState(false);
  const [kept, setKept] = useState(null);
  const end = async () => {
    setBusy(true);
    try {
      const entry = { ...press, bookingId: b._id, bookingCode: b.code, kind: 'day-end', pressedAt: new Date().toISOString(), body: {} };
      const answer = keepOnly ? { kept: keepOnly(entry) } : await sendOrKeep(userId, entry);
      if (answer.booking) { toast.show({ tone: 'success', title: t('visits.ended') }); onDone?.(answer.booking); } else setKept(answer.kept);
    } catch (err) {
      toast.show({ tone: 'danger', title: te(apiError(err)) });
    } finally {
      setBusy(false);
      setPress(null);
    }
  };
  if (kept !== null) return <Alert tone={kept ? 'info' : 'danger'}>{t(kept ? 'visits.queue.savedEnd' : 'visits.queue.cannot')}</Alert>;
  return (
    <>
      <Button variant="secondary" size="lg" icon={Moon} onClick={() => setPress({ clientId: newClientId() })}>{t('visits.endDay')}</Button>
      <ConfirmDialog open={Boolean(press)} title={t('visits.endDay')} message={t('visits.endAsk')} confirmLabel={t('visits.endDay')} loading={busy} onCancel={() => setPress(null)} onConfirm={end} />
    </>
  );
}

export default function WorkerVisit({ booking: b, onChanged, compact = false }) {
  const { t, formatDate } = useT();
  const { user } = useAuth();
  if (!b.visit) return null;
  const can = (name) => b.visitActions?.includes(name);
  const open = b.visit.days.find((d) => d.open);
  const buttons = ['arrive', 'add_code', 'end_day', 'checklist'].some(can);
  if (!buttons && (compact || b.visit.days.length === 0)) return null;
  const Box = compact ? 'div' : 'section';
  return (
    <Box className={compact ? styles.flow : `${styles.section} ${can('arrive') ? styles.mustAct : ''}`} aria-labelledby={compact ? undefined : 'visit-title'} data-testid="worker-visit">
      {!compact && <h2 id="visit-title" className={styles.title}><MapPinCheck size={22} aria-hidden="true" /> {t('visits.title')}</h2>}
      {open && <p className={styles.strong}><Clock size={18} aria-hidden="true" /> {t('visits.since', { time: clock(formatDate, open.pressedAt) })}</p>}
      {can('add_code') && <p className={styles.notice}>{t('visits.notConfirmed')}</p>}
      {buttons && (
        <div className={styles.actions}>
          {can('arrive') && <Button to={arrivePath(b._id)} size="lg" icon={MapPinCheck}>{t('visits.arrive')}</Button>}
          {can('add_code') && <Button to={arrivePath(b._id)} variant="secondary" size="lg" icon={KeyRound}>{t('visits.writeCode')}</Button>}
          {can('end_day') && <EndDay booking={b} userId={user._id} onDone={onChanged} />}
          {can('checklist') && !compact && <Button to={`${arrivePath(b._id)}?list=1`} variant="ghost" icon={ListChecks}>{t('visits.list.open')}</Button>}
        </div>
      )}
      {b.visit.needsCheckIn && can('arrive') && <p className={styles.muted}>{t('visits.needed')}</p>}
      {!compact && <DaysList days={b.visit.days} viewer="worker" />}
    </Box>
  );
}
