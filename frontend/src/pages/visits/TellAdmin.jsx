// /worker/jobs/:id/tell-admin and /bookings/:id/tell-admin — "Tell the admin" that something is not safe (Module 10). ?kind=danger: chosen already.
// It is not a rescue service: the page says so, with the numbers to call, above every step.
import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Lock, Phone, Send, Siren } from 'lucide-react';
import API from '../../api';
import { Alert, Button, ConfirmDialog, EmptyState, PageHeader, RadioCardGroup, TextArea } from '../../components/ui';
import { useAuth } from '../../context/auth';
import EmergencyButton from '../../features/visits/EmergencyButton';
import { REPORT_ICONS } from '../../features/visits/visitText';
import ListenButton from '../../features/wage/ListenButton';
import { useApiQuery } from '../../hooks/useApiQuery';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { useDocumentTitle, useT } from '../../i18n';
import { PageLoading } from '../../routes/guards';
import { apiError, apiFieldErrors } from '../../utils/apiErrors';
import styles from '../../features/visits/Visits.module.css';

const KINDS = Object.keys(REPORT_ICONS);
const TEXT_MAX = 300;
const CALL_FIRST = { injury: '1122', threat: '15' };

export default function TellAdmin() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const viewer = user?.role === 'worker' ? 'worker' : 'customer';
  const { t, te } = useT();
  useDocumentTitle(t('visits.report.button'));
  const { data, error: loadError, status, loading } = useApiQuery(`/bookings/${encodeURIComponent(id)}`);
  const given = KINDS.includes(params.get('kind')) ? params.get('kind') : null;
  const [kind, setKind] = useState(given);
  const [step, setStep] = useState(given ? 'words' : 'kind');
  const [text, setText] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);
  const heading = useRef(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    heading.current?.focus();
  }, [step, sent]);
  const guard = useUnsavedChanges(!sent && Boolean(text.trim()));
  const home = viewer === 'worker' ? '/worker/jobs' : '/bookings';
  if (loading) return <PageLoading />;
  if (status === 404 || status === 400) return <EmptyState art="not-found" headingLevel={1} title={t('booking.detail.notFound')} description={t('booking.detail.notFoundText')} action={<Button to={home}>{t('booking.detail.back')}</Button>} />;
  if (loadError) return <><Alert tone="danger">{te(loadError)}</Alert><EmergencyButton /></>;

  const b = data.booking;
  const toBooking = <Button to={`${home}/${b._id}`} variant="secondary" icon={ArrowLeft}>{t('record.back')}</Button>;
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const answer = await API.post(`/bookings/${b._id}/safety-reports`, { kind, text: text.trim() });
      setSent(answer.data.booking.safetyReports.at(-1) ?? { code: '' });
    } catch (err) {
      setError(apiFieldErrors(err).text ?? apiError(err));
    } finally {
      setBusy(false);
    }
  };
  const title = t(step === 'kind' ? 'visits.report.kindTitle' : 'visits.report.wordsTitle');
  const number = CALL_FIRST[kind];
  return (
    <div className={styles.page}>
      <Button to={`${home}/${b._id}`} variant="ghost" size="sm" icon={ArrowLeft}>{t('record.back')}</Button>
      <PageHeader eyebrow={<span>{t('booking.card.code')} <span dir="ltr" className="tabular">{b.code}</span></span>} title={t('visits.report.button')} />
      <div className={styles.flow}>
        {number && !sent && <ul className={styles.calls}><li><a className={styles.call} href={`tel:${number}`}><Phone size={28} aria-hidden="true" /> <span className={styles.number} dir="ltr">{number}</span><span className={styles.callWhat} style={{ gridColumn: '1 / -1' }}>{t(`safety.emergency.number.${kind === 'injury' ? 'rescue' : 'police'}`)}</span></a></li></ul>}
        <p className={styles.urgent}><Siren size={20} aria-hidden="true" /> {t('visits.report.note')}</p>
        <div className={styles.actions}><EmergencyButton booking={b} /><ListenButton small build={(st) => st('visits.report.note')} /></div>
        {sent ? (
          <section className={`${styles.section} ${styles.good}`} aria-labelledby="report-title" data-testid="report-sent">
            <h2 id="report-title" ref={heading} tabIndex={-1} className={styles.title}>{t('visits.report.sent', { code: sent.code })}</h2>
            <div className={styles.actions}>{toBooking}</div>
          </section>
        ) : !b.visitActions?.includes('report') ? <EmptyState art="all-done" title={t('visits.report.button')} description={t('visits.flow.notNeeded')} action={toBooking} /> : (
          <section className={styles.section} aria-labelledby="report-title" data-testid="report-flow" data-step={step}>
            <h2 id="report-title" ref={heading} tabIndex={-1} className={styles.title}>{title}</h2>
            {step === 'kind' ? (
              <>
                <RadioCardGroup legend={<span className="visually-hidden">{title}</span>} name="report-kind" value={kind} onChange={(value) => { setError(null); setKind(value); }} error={error} assist="visits.kind" listen="reportKind"
                  options={KINDS.map((k) => ({ value: k, title: t(`visits.report.kinds.${k}`), icon: REPORT_ICONS[k] }))} />
                <div className={styles.actions}><Button icon={ArrowRight} onClick={() => (kind ? setStep('words') : setError({ code: 'SAFETY_KIND_INVALID' }))}>{t('cases.step.next')}</Button></div>
              </>
            ) : (
              <>
                <p className={styles.strong}>{t(`visits.report.kinds.${kind}`)}</p>
                <TextArea label={title} hint={t('visits.report.wordsHint')} maxLength={TEXT_MAX} rows={4} urdu value={text} onChange={(e) => setText(e.target.value)} error={error} assist="visits.words" />
                {kind === 'threat' && <p className={styles.notice}><Lock size={18} aria-hidden="true" /> {t('visits.report.secret')}</p>}
                <div className={styles.actions}>
                  <Button variant="secondary" icon={ArrowLeft} onClick={() => { setError(null); setStep('kind'); }}>{t('common.back')}</Button>
                  <Button size="lg" icon={Send} loading={busy} onClick={send}>{t('cases.send')}</Button>
                </div>
              </>
            )}
          </section>
        )}
      </div>
      <ConfirmDialog open={guard.blocked} title={t('editor.unsavedTitle')} message={t('visits.report.leaveAsk')} confirmLabel={t('editor.leave')} cancelLabel={t('editor.stay')} tone="danger" onConfirm={guard.leave} onCancel={guard.stay} />
    </div>
  );
}
