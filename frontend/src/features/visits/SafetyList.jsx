// "Before you start": one thing per screen, Done or Not possible here. For the worker's own safety; it changes nothing in the rating.
// An important thing that is not possible here -> a red page "Stop. Do not start yet."
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, CircleCheck, OctagonAlert, ShieldAlert, X } from 'lucide-react';
import API from '../../api';
import { Alert, Button, RadioCardGroup } from '../../components/ui';
import { useT } from '../../i18n';
import ListenButton from '../wage/ListenButton';
import { IMPORTANT_ITEMS, ITEM_ICONS, tellAdminPath } from './visitText';
import styles from './Visits.module.css';

// save: false = the arrival still waits in this phone, so the answers cannot be sent. children: the way back, on the last screen.
export default function SafetyList({ bookingId, items, save = true, onBooking, children }) {
  const { t } = useT();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState({});
  const [error, setError] = useState(null);
  const [stopped, setStopped] = useState(false);
  const [end, setEnd] = useState(null); // 'saved' | 'notSaved' | 'skipped'
  const [busy, setBusy] = useState(false);
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus(); }, [step, stopped, end]);
  const item = items[step];
  const Icon = ITEM_ICONS[item];

  const send = async (all) => {
    if (!save) return false;
    try {
      const { data } = await API.post(`/bookings/${bookingId}/checklist`, { answers: Object.entries(all).map(([id, answer]) => ({ item: id, answer })) });
      onBooking?.(data.booking);
      return true;
    } catch {
      return false; // the work never waits for this list
    }
  };
  const goOn = async (all) => {
    setStopped(false);
    if (step + 1 < items.length) { setStep(step + 1); return; }
    setBusy(true);
    setEnd((await send(all)) ? 'saved' : 'notSaved');
    setBusy(false);
  };
  const next = () => {
    if (!answers[item]) { setError('cases.step.choose'); return; }
    if (answers[item] === 'not_possible' && IMPORTANT_ITEMS.includes(item)) { setStopped(true); return; }
    goOn(answers);
  };
  const safeNow = () => {
    const all = { ...answers, [item]: 'done' };
    setAnswers(all);
    goOn(all);
  };
  const tellAdmin = async () => {
    setBusy(true);
    await send(answers); // what was seen so far is kept
    navigate(tellAdminPath('worker', bookingId, 'danger'));
  };

  if (end) {
    return (
      <section className={`${styles.section} ${styles.flow} ${styles.good}`} aria-labelledby="list-title" data-testid="safety-end">
        <h2 id="list-title" ref={heading} tabIndex={-1} className={styles.bigLine}><span className={styles.bigIcon}><CircleCheck size={30} aria-hidden="true" /></span> {t('visits.list.finished')}</h2>
        {end === 'notSaved' && <Alert tone="info">{t('visits.list.notSaved')}</Alert>}
        <div className={styles.actions}>{children}</div>
      </section>
    );
  }
  if (stopped) {
    return (
      <section className={`${styles.section} ${styles.flow} ${styles.stop}`} role="alert" aria-labelledby="list-title" data-testid="safety-stop">
        <h2 id="list-title" ref={heading} tabIndex={-1} className={styles.title}><OctagonAlert size={36} aria-hidden="true" /> {t('visits.list.stop')}</h2>
        <p className={styles.plain}>{t('visits.list.stopWhy')}</p>
        <p className={styles.bigLine}><span className={styles.bigIcon}><Icon size={30} aria-hidden="true" /></span> {t(`safety.items.${item}`)}</p>
        <ListenButton build={(st) => `${st('visits.list.stop')} ${st('visits.list.stopWhy')} ${st(`safety.items.${item}`)}`} />
        <div className={styles.actions}>
          <Button size="lg" variant="danger" icon={ShieldAlert} loading={busy} onClick={tellAdmin}>{t('visits.list.tell')}</Button>
          <Button size="lg" variant="secondary" icon={Check} disabled={busy} onClick={safeNow}>{t('visits.list.safeNow')}</Button>
        </div>
      </section>
    );
  }
  return (
    <section className={`${styles.section} ${styles.flow}`} aria-labelledby="list-title" data-testid="safety-list" data-item={item}>
      <p className={styles.muted}>{t('visits.list.title')} · {t('cases.step.number', { n: step + 1, all: items.length })}</p>
      {step === 0 && <p className={styles.plain}>{t('visits.list.lead')}</p>}
      <h2 id="list-title" ref={heading} tabIndex={-1} className={styles.bigLine}><span className={styles.bigIcon}><Icon size={30} aria-hidden="true" /></span> {t(`safety.items.${item}`)}</h2>
      <ListenButton build={(st) => st(`safety.items.${item}`)} />
      <RadioCardGroup key={item} legend={<span className="visually-hidden">{t(`safety.items.${item}`)}</span>} name={`safety-${item}`} columns={2} value={answers[item] ?? null} error={error} assist="visits.list" listen="safetyAnswer"
        onChange={(value) => { setError(null); setAnswers({ ...answers, [item]: value }); }}
        options={[{ value: 'done', title: t('visits.list.done'), icon: Check }, { value: 'not_possible', title: t('visits.list.not_possible'), icon: X }]} />
      <div className={styles.actions}>
        <Button icon={ArrowRight} loading={busy} onClick={next}>{t('cases.step.next')}</Button>
        {step === 0 && <Button variant="ghost" onClick={() => setEnd('skipped')}>{t('visits.list.skip')}</Button>}
      </div>
    </section>
  );
}
