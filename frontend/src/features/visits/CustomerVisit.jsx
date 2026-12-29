// The customer's side of an arrival: the code for the worker, the question "Is the worker with you?", and the place of work (optional).
// The code is only in the answer of this one booking, only while it is accepted.
import { useState } from 'react';
import { DoorOpen, KeyRound, RefreshCw, Share2, UserCheck, UserX } from 'lucide-react';
import API from '../../api';
import { Alert, Button, ConfirmDialog, useToast } from '../../components/ui';
import { useT } from '../../i18n';
import { apiError } from '../../utils/apiErrors';
import { dayWords, pktDay } from '../booking/bookingText';
import ListenButton from '../wage/ListenButton';
import DaysList from './DaysList';
import SavePlace from './SavePlace';
import { isProven } from './visitText';
import styles from './Visits.module.css';

export default function CustomerVisit({ booking: b, onChanged }) {
  const { t, te, formatDate } = useT();
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const [asking, setAsking] = useState(false);
  const { visit } = b;
  if (!visit) return null;
  const can = (name) => b.visitActions?.includes(name);
  if (b.status !== 'accepted' && visit.days.length === 0) return null;

  const press = async (name, path, body, done) => {
    setBusy(name);
    try {
      const { data } = await API.post(`/bookings/${b._id}/${path}`, body);
      toast.show({ tone: 'success', title: t(done) });
      onChanged(data.booking);
    } catch (err) {
      toast.show({ tone: 'danger', title: te(apiError(err)) });
    } finally {
      setBusy(null);
      setAsking(false);
    }
  };
  const today = pktDay();
  const last = visit.days.at(-1);
  const now = !visit.question || visit.question === today;
  const question = (say, words) => (now ? say('visits.customer.question') : say('visits.customer.questionDay', { date: words }));
  const confirmed = b.status === 'accepted' && !visit.code && isProven(last);
  return (
    <section className={`${styles.section} ${can('answer') ? styles.mustAct : ''}`} aria-labelledby="visit-title" data-testid="customer-visit">
      <h2 id="visit-title" className={styles.title}><DoorOpen size={22} aria-hidden="true" /> {t('visits.title')}</h2>
      {can('answer') && (
        <div className={styles.flow} data-testid="arrival-question">
          <p className={styles.strong}>{question(t, dayWords(t, formatDate, visit.question))}</p>
          <ListenButton small build={(st) => question(st, formatDate(`${visit.question}T12:00:00Z`, { day: 'numeric', month: 'long' }))} />
          <div className={styles.pair}>
            <Button size="lg" variant="secondary" icon={UserCheck} loading={busy === 'yes'} disabled={Boolean(busy)} onClick={() => press('yes', 'arrival', { here: true }, 'visits.customer.thanks')}>{t(now ? 'visits.customer.yes' : 'visits.customer.yesDay')}</Button>
            <Button size="lg" variant="secondary" icon={UserX} loading={busy === 'no'} disabled={Boolean(busy)} onClick={() => press('no', 'arrival', { here: false }, 'visits.customer.noted')}>{t(now ? 'visits.customer.no' : 'visits.customer.noDay')}</Button>
          </div>
        </div>
      )}
      {visit.code && (
        <div className={styles.flow} data-testid="arrival-code">
          <h3 className={styles.title}><KeyRound size={20} aria-hidden="true" /> {t('visits.customer.codeTitle')}</h3>
          {visit.codeLocked ? <Alert tone="warning">{t('visits.customer.locked')}</Alert> : (
            <>
              <p className={styles.code} dir="ltr">{visit.code}</p>
              <p className={styles.urgent}>{t('visits.customer.codeHint')}</p>
              <ListenButton build={(st) => `${st('visits.customer.codeSpoken', { digits: visit.code.split('').join(', ') })} ${st('visits.customer.codeHint')}`} />
            </>
          )}
          <div className={styles.actions}>
            {!visit.codeLocked && (
              <a className={styles.whatsapp} href={`https://wa.me/?text=${encodeURIComponent(t('visits.customer.shareText', { code: visit.code }))}`} target="_blank" rel="noopener noreferrer">
                <Share2 size={20} aria-hidden="true" /> {t('visits.customer.share')}
              </a>
            )}
            {!visit.codeLocked && <p className={styles.muted}>{t('visits.customer.shareHint')}</p>}
            {can('new_code') && <Button variant={visit.codeLocked ? 'primary' : 'ghost'} icon={RefreshCw} loading={busy === 'code'} onClick={() => press('code', 'arrival-code', {}, 'visits.customer.newCodeDone')}>{t('visits.customer.newCode')}</Button>}
          </div>
        </div>
      )}
      {confirmed && <p className={styles.notice}>{t('visits.customer.today')}</p>}
      {last?.customerSays?.here === false && !isProven(last) && b.status === 'accepted' && <p className={styles.notice}>{t('visits.customer.afterNo')}</p>}
      {can('say_arrived') && <div className={styles.actions}><Button variant="secondary" icon={UserCheck} onClick={() => setAsking(true)}>{t('visits.customer.arrived')}</Button></div>}
      <DaysList days={visit.days} viewer="customer" />
      {can('place') && <SavePlace booking={b} onChanged={onChanged} />}
      <ConfirmDialog open={asking} title={t('visits.customer.arrived')} message={t('visits.customer.arrivedAsk')} confirmLabel={t('visits.customer.yes')} loading={busy === 'arrived'} onCancel={() => setAsking(false)}
        onConfirm={() => press('arrived', 'arrival', { here: true }, 'visits.customer.thanks')} />
    </section>
  );
}
