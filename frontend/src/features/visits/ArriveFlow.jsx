// "I have arrived", one question per screen: the code -> (without it) why -> may we look once where this phone is? -> what was saved -> the safety list.
// Nobody is locked out: without a code, without a place and without internet the arrival is saved too.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BadgeCheck, CircleCheck, CloudOff, KeyRound, ListChecks, MapPin, MapPinOff } from 'lucide-react';
import API from '../../api';
import { Alert, Button, ConfirmDialog, RadioCardGroup, Spinner, TextField } from '../../components/ui';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { useT } from '../../i18n';
import { apiError, apiFieldErrors } from '../../utils/apiErrors';
import { westernDigits } from '../../utils/masks';
import ListenButton from '../wage/ListenButton';
import SafetyList from './SafetyList';
import { readPlace } from './place';
import { NO_CODE_ICONS, isProven, newClientId, resultKey } from './visitText';
import { keep, sendOrKeep } from './visitQueue';
import styles from './Visits.module.css';

const TITLES = { code: 'visits.flow.codeTitle', why: 'visits.flow.whyTitle', place: 'visits.flow.placeTitle', result: 'visits.title' };

// job: the booking, or a saved job (offline: everything goes into the phone). onlyCode: today's arrival is saved already and now gets its code.
// list: open the safety list at once. children: the way back, shown on the last screen.
export default function ArriveFlow({ job, userId, offline = false, onlyCode = false, list = false, onBooking, children }) {
  const { t, te } = useT();
  const [step, setStep] = useState(list ? 'list' : 'code');
  const [code, setCode] = useState('');
  const [noCode, setNoCode] = useState(null);
  const [place, setPlace] = useState(null); // 'yes' | 'no'
  const [looking, setLooking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [problem, setProblem] = useState(null); // the phone gave no place: said simply, and on we go
  const [result, setResult] = useState(null); // { arrival } or { kept }
  const [press] = useState(() => ({ clientId: newClientId() }));
  const looks = useRef(0); // which look at the place counts: "go on without it" makes a running one worthless
  const heading = useRef(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    heading.current?.focus();
  }, [step]);
  useEffect(() => () => { looks.current += 1; }, []);
  const guard = useUnsavedChanges(!result && Boolean(code || noCode));
  const go = (to) => { setError(null); setStep(to); };
  const items = job.safetyItems ?? [];

  const send = async (body) => {
    setBusy(true);
    setError(null);
    const entry = { ...press, bookingId: job._id, bookingCode: job.code, kind: 'check-in', pressedAt: new Date().toISOString(), body };
    try {
      const answer = offline ? { kept: keep(userId, entry) } : await sendOrKeep(userId, entry);
      setResult(answer);
      if (answer.booking) onBooking?.(answer.booking);
      setStep('result');
    } catch (err) {
      setError(apiFieldErrors(err).code ?? apiError(err));
    } finally {
      setBusy(false);
    }
  };
  const sendCode = () => {
    if (!/^\d{4}$/.test(code)) { setError({ code: 'CODE_INVALID' }); return; }
    send({ code });
  };
  const look = async () => {
    const mine = (looks.current += 1);
    setLooking(true);
    setError(null);
    const found = await readPlace();
    if (looks.current !== mine) return null;
    setLooking(false);
    if (found.problem) setProblem(found.problem);
    return found;
  };
  const answerPlace = async (value) => {
    if (!value) { setError('cases.step.choose'); return; }
    if (value === 'no') { looks.current += 1; setLooking(false); send({ noCode, readingProblem: 'skipped' }); return; }
    const found = await look();
    if (found) send({ noCode, ...(found.reading ? { reading: found.reading } : { readingProblem: found.problem }) });
  };
  // extra proof after a right code: the same way, only with the place
  const addPlace = async () => {
    const found = await look();
    if (!found?.reading) return;
    setBusy(true);
    try {
      const { data } = await API.post(`/bookings/${job._id}/check-in`, { clientId: newClientId(), reading: found.reading });
      setResult((old) => ({ ...old, booking: data.booking, placeAdded: data.arrival?.place }));
      onBooking?.(data.booking);
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  if (step === 'list') return <SafetyList bookingId={job._id} items={items} save={result?.kept === undefined} onBooking={onBooking}>{children}</SafetyList>;

  const good = isProven(result?.arrival);
  const said = !result ? null : result.kept === undefined ? `visits.flow.result.${resultKey(result.arrival)}` : `visits.queue.${result.kept ? 'saved' : 'cannot'}`;
  const ResultIcon = good ? BadgeCheck : result?.kept !== undefined ? CloudOff : CircleCheck;
  const canAddPlace = good && !result.placeAdded && result.booking?.visitActions?.includes('add_place');
  return (
    <section className={`${styles.section} ${styles.flow} ${good ? styles.good : ''}`} aria-labelledby="flow-title" data-testid="arrive-flow" data-step={step}>
      {step === 'result' ? (
        <h2 id="flow-title" ref={heading} tabIndex={-1} className={styles.bigLine}><span className={styles.bigIcon}><ResultIcon size={30} aria-hidden="true" /></span> <span>{t(said)}</span></h2>
      ) : <h2 id="flow-title" ref={heading} tabIndex={-1} className={styles.title}>{t(TITLES[step])}</h2>}

      {step === 'code' && (
        <form className={styles.flow} noValidate onSubmit={(e) => { e.preventDefault(); sendCode(); }}>
          <div className={styles.codeField}>
            <TextField label={t('visits.flow.codeLabel')} hint={t('visits.flow.codeHint')} inputMode="numeric" autoComplete="off" dir="ltr" icon={KeyRound} assist="visits.code" speak="digits"
              value={code} onChange={(e) => { setError(null); setCode(westernDigits(e.target.value).replace(/\D/g, '').slice(0, 4)); }} error={error} />
          </div>
          <div className={styles.actions}><Button type="submit" size="lg" icon={ArrowRight} loading={busy}>{t('cases.step.next')}</Button></div>
          {!onlyCode && <div className={styles.actions}><Button variant="ghost" onClick={() => go('why')}>{t('visits.flow.noCode')}</Button></div>}
        </form>
      )}
      {step === 'why' && (
        <RadioCardGroup legend={<span className="visually-hidden">{t(TITLES.why)}</span>} name="no-code" value={noCode} onChange={(value) => { setError(null); setNoCode(value); }} error={error} assist="visits.noCode" listen="noCode"
          options={Object.keys(NO_CODE_ICONS).map((r) => ({ value: r, title: t(`visits.flow.why.${r}`), icon: NO_CODE_ICONS[r] }))} />
      )}
      {step === 'place' && (looking ? (
        <p className={styles.notice} role="status"><Spinner size={20} /> {t('visits.flow.looking')}</p>
      ) : (
        <>
          <p className={styles.plain}>{t('visits.flow.placeHint')}</p>
          <RadioCardGroup legend={<span className="visually-hidden">{t(TITLES.place)}</span>} name="place-ask" columns={2} value={place} onChange={(value) => { setError(null); setPlace(value); }} error={typeof error === 'string' ? error : null} assist="visits.place" listen="placeAsk"
            options={[{ value: 'yes', title: t('visits.flow.placeYes'), icon: MapPin }, { value: 'no', title: t('visits.flow.placeNo'), icon: MapPinOff }]} />
          {error && typeof error !== 'string' && <Alert tone="danger">{te(error)}</Alert>}
        </>
      ))}
      {['why', 'place'].includes(step) && (
        <div className={styles.actions}>
          {!looking && !busy && <Button variant="secondary" icon={ArrowLeft} onClick={() => go(step === 'why' ? 'code' : 'why')}>{t('common.back')}</Button>}
          {step === 'why' && <Button icon={ArrowRight} onClick={() => (noCode ? go('place') : setError({ code: 'NO_CODE_INVALID' }))}>{t('cases.step.next')}</Button>}
          {step === 'place' && (looking ? <Button variant="secondary" onClick={() => answerPlace('no')}>{t('visits.flow.placeNo')}</Button> : <Button icon={ArrowRight} loading={busy} onClick={() => answerPlace(place)}>{t('cases.step.next')}</Button>)}
        </div>
      )}

      {step === 'result' && (
        <>
          {problem && <p className={styles.notice}>{t(`visits.flow.${problem}`)}</p>}
          {result.placeAdded && <p className={styles.notice}><MapPin size={18} aria-hidden="true" /> {t(`visits.place.${result.placeAdded}`)}</p>}
          {!good && result.kept === undefined && <p className={styles.plain}>{t('visits.flow.asked')}</p>}
          <ListenButton build={(st) => [st(said), !good && result.kept === undefined && st('visits.flow.asked')].filter(Boolean).join(' ')} />
          {looking && <p className={styles.notice} role="status"><Spinner size={20} /> {t('visits.flow.looking')}</p>}
          {canAddPlace && !looking && !problem && (
            <div className={styles.placeBox}>
              <p className={styles.muted}>{t('visits.flow.addPlaceHint')}</p>
              <div className={styles.actions}><Button variant="secondary" size="sm" icon={MapPin} loading={busy} onClick={addPlace}>{t('visits.flow.addPlace')}</Button></div>
            </div>
          )}
          {error && <Alert tone="danger">{te(error)}</Alert>}
          <div className={styles.actions}>
            {items.length > 0 && result.kept !== false && <Button size="lg" icon={ListChecks} onClick={() => go('list')}>{t('visits.list.title')}</Button>}
            {children}
          </div>
        </>
      )}
      <ConfirmDialog open={guard.blocked} title={t('editor.unsavedTitle')} message={t('visits.flow.leaveAsk')} confirmLabel={t('editor.leave')} cancelLabel={t('editor.stay')} tone="danger" onConfirm={guard.leave} onCancel={guard.stay} />
    </section>
  );
}
