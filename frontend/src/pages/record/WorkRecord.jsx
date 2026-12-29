// /bookings/:id/record and /worker/jobs/:id/record — the work record of one booking (Module 8): what was agreed, the photos, the
// payments, every step with its seal, the result of the check (made by the server each time the page is opened), and the receipt.
// "Print or save" gives the same page on paper, with the short codes. No phone number and no payment note is in this answer.
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeft, Banknote, Camera } from 'lucide-react';
import { Alert, Button, EmptyState, PageHeader } from '../../components/ui';
import { useAuth } from '../../context/auth';
import { useApiQuery } from '../../hooks/useApiQuery';
import { useTaxonomy } from '../../hooks/useTaxonomy';
import { useDocumentTitle, useT } from '../../i18n';
import { PageLoading } from '../../routes/guards';
import { PhotoStages } from '../../features/record/PhotosCard';
import ReceiptBox from '../../features/record/ReceiptBox';
import { Agreed, RecordCheck, RecordSteps } from '../../features/record/RecordParts';
import { LONG_DATE } from '../../features/record/recordText';
import { decisionText } from '../../features/cases/caseText';
import { dayDate, rupees } from '../../features/wage/wageText';
import styles from '../../features/record/Record.module.css';

function Payments({ payments }) {
  const { t, formatDate, formatNumber } = useT();
  return (
    <section className={styles.section} aria-labelledby="payments-title">
      <h2 id="payments-title" className={styles.sectionTitle}><Banknote size={20} aria-hidden="true" /> {t('wage.pay.title')}</h2>
      {payments.length === 0 ? <p className={styles.plain}>{t('wage.record.noPayments')}</p> : (
        <ul className={styles.steps}>
          {payments.map((p) => (
            <li key={p._id} className={styles.step} data-sealed={p.status === 'confirmed'}>
              <span className={styles.muted}>{p.paidOn && dayDate(formatDate, p.paidOn)}</span>
              <span><strong>{rupees(t, formatNumber, p.amount)}</strong> · {t(`wage.kind.${p.kind}`)} · {t(`wage.method.name.${p.method}`)}</span>
              <span>{t(`wage.record.${p.status}`)}</span>
              {p.decision && <strong>{decisionText(t, (n) => rupees(t, formatNumber, n), p.decision)}</strong>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function WorkRecord() {
  const { id } = useParams();
  const { user } = useAuth();
  const viewer = user?.role === 'worker' ? 'worker' : 'customer';
  const { t, te, formatDate } = useT();
  const { skillName } = useTaxonomy();
  useDocumentTitle(t('record.title'));
  const [openedAt] = useState(() => new Date());
  const { data, error, status, loading, stale, reload } = useApiQuery(`/bookings/${encodeURIComponent(id)}/record`, undefined, { keepPrevious: true });
  const back = viewer === 'worker' ? `/worker/jobs/${id}` : `/bookings/${id}`;
  if (loading && !stale) return <PageLoading />;
  if (status === 404 || status === 400) return <EmptyState art="not-found" headingLevel={1} title={t('booking.detail.notFound')} description={t('booking.detail.notFoundText')} />;
  if (error) return <Alert tone="danger" action={<Button size="sm" variant="secondary" onClick={reload}>{t('common.tryAgain')}</Button>}>{te(error)}</Alert>;
  const r = data.record;
  const agreed = r.entries.findLast((e) => e.kind === 'agreement');
  const consent = agreed?.content?.consent;
  const empty = r.entries.length === 0;
  // an agreement without an entry: older than the records, or its seal is missing. Then "no price was agreed" would be wrong.
  const unsealedAgreement = [...r.check.before, ...r.check.waiting, ...r.check.problems.map((p) => p.key)].some((key) => String(key).startsWith('agreement:'));
  return (
    <div className={styles.page}>
      <div className={styles.noPrint}><Button to={back} variant="ghost" size="sm" icon={ArrowLeft}>{t('record.back')}</Button></div>
      <PageHeader title={t('record.title')} description={t('record.lead')} />
      <article className={styles.paper} data-testid="work-record">
        <h2 className={styles.printOnly}>{t('record.title')}</h2>
        <dl className={styles.facts}>
          <div className={styles.fact}><dt>{t('wage.record.code')}</dt><dd><span dir="ltr" className="tabular">{r.code}</span></dd></div>
          <div className={styles.fact}><dt>{t('wage.record.work')}</dt><dd>{skillName({ skillId: r.booking.skillId, name: r.booking.skillName })}</dd></div>
          <div className={styles.fact}><dt>{t('wage.record.date')}</dt><dd>{dayDate(formatDate, r.booking.preferredDate)}</dd></div>
        </dl>
        <RecordCheck check={r.check} onReload={reload} busy={stale} />
        {agreed && <Agreed content={agreed.content} version={consent?.version} agreedAt={consent?.agreedAt} offeredBy={consent?.offeredBy} agreedBy={consent?.agreedBy} />}
        {!agreed && !empty && !unsealedAgreement && <p className={styles.plain}>{t('record.agreement.noneRecord')}</p>}
        {r.photos.length > 0 && (
          <section className={styles.section} aria-labelledby="record-photos-title">
            <h2 id="record-photos-title" className={styles.sectionTitle}><Camera size={20} aria-hidden="true" /> {t('record.photos.title')}</h2>
            <PhotoStages photos={r.photos} bookingId={r.booking._id} viewer={null} />
          </section>
        )}
        {(r.payments.length > 0 || agreed) && <Payments payments={r.payments} />}
        {!empty && <RecordSteps entries={r.entries} />}
        {!empty && <ReceiptBox code={r.code} receipt={r.receipt} state={r.check.state} />}
        <p className={styles.muted}>{t('wage.record.madeOn', { date: formatDate(openedAt, LONG_DATE) })}</p>
      </article>
    </div>
  );
}
