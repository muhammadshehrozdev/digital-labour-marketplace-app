// /bookings/:id/problem and /worker/jobs/:id/problem — "Report a problem" (Module 9). ?payment=<id>: about one payment that is not right.
import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import API from '../../api';
import { Alert, Button, EmptyState, PageHeader } from '../../components/ui';
import { useAuth } from '../../context/auth';
import CaseFlow from '../../features/cases/CaseFlow';
import { OptionsError, WhatNext } from '../../features/cases/CaseParts';
import { useMoney } from '../../features/cases/useMoney';
import VoiceBox from '../../features/cases/VoiceBox';
import { basePath, casePath } from '../../features/cases/caseText';
import { useCaseOptionsQuery } from '../../features/cases/useCaseOptions';
import { useApiQuery } from '../../hooks/useApiQuery';
import { useTaxonomy } from '../../hooks/useTaxonomy';
import { useDocumentTitle, useT } from '../../i18n';
import { PageLoading } from '../../routes/guards';
import styles from '../../features/cases/Cases.module.css';

export default function ReportProblem() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const viewer = user?.role === 'worker' ? 'worker' : 'customer';
  const { t, te } = useT();
  const { skillName } = useTaxonomy();
  const money = useMoney();
  const meta = useCaseOptionsQuery();
  const { options } = meta;
  useDocumentTitle(t('cases.report'));
  const { data, error, status, loading } = useApiQuery(`/bookings/${encodeURIComponent(id)}`);
  const [sent, setSent] = useState(null);
  const home = viewer === 'worker' ? '/worker/jobs' : '/bookings';
  if (meta.error && !loading && !error) return <OptionsError {...meta} />;
  if (loading || (!options && !error)) return <PageLoading />;
  if (status === 404 || status === 400) return <EmptyState art="not-found" headingLevel={1} title={t('booking.detail.notFound')} description={t('booking.detail.notFoundText')} action={<Button to={home}>{t('booking.detail.back')}</Button>} />;
  if (error) return <Alert tone="danger">{te(error)}</Alert>;

  const b = data.booking;
  const back = basePath(viewer, b._id);
  const open = b.caseActions?.open ?? [];
  const payment = (b.caseActions?.payments ?? []).includes(params.get('payment')) ? b.payments.find((p) => String(p._id) === params.get('payment')) : null;
  const header = (
    <>
      <Button to={back} variant="ghost" size="sm" icon={ArrowLeft}>{t('record.back')}</Button>
      <PageHeader eyebrow={<span>{t('booking.card.code')} <span dir="ltr" className="tabular">{b.code}</span></span>} title={t(payment ? 'cases.askAdmin' : 'cases.report')} description={skillName({ skillId: b.skillId, name: b.skillName })} />
    </>
  );
  if (sent) {
    return (
      <div className={`${styles.page} ${styles.flow}`}>
        {header}
        <Alert tone="success">{t('cases.next.sent')}</Alert>
        <VoiceBox c={sent} target="statement" recording={sent.statement?.recording ?? null} onChanged={setSent} />
        <WhatNext days={options.answerDays} photos={['quality', 'damage'].includes(sent.kind)} />
        <div className={styles.actions}><Button to={casePath(viewer, b._id, sent._id)} icon={ArrowRight}>{t('cases.next.open')}</Button></div>
      </div>
    );
  }
  if (open.length === 0 && !payment) {
    return (
      <div className={styles.page}>
        {header}
        <EmptyState art="all-done" title={t('cases.nothingToReport')} description={t('cases.nothingToReportText')} action={<Button to={back}>{t('record.back')}</Button>} />
      </div>
    );
  }
  const send = async (body) => {
    const { data: answer } = await API.post(`/bookings/${b._id}/cases`, payment ? { ...body, kind: 'payment', paymentId: payment._id } : body);
    setSent(answer.case);
  };
  return (
    <div className={styles.page}>
      {header}
      <CaseFlow bookingId={b._id} viewer={viewer} kinds={open} kind={payment ? 'payment' : null} cards={options.cards} values={options.claims} textMax={options.textMax} onSend={send}>
        {payment && <p className={styles.notice}>{t('cases.page.paymentLine', { amount: money(payment.amount) })}</p>}
      </CaseFlow>
    </div>
  );
}
