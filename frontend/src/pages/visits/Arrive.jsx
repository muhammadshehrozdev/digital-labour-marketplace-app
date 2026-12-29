// /worker/jobs/:id/arrive — "I have arrived" (Module 10). ?list=1: only the safety list. Without a connection the saved job of this phone is used.
import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Alert, Button, EmptyState, PageHeader } from '../../components/ui';
import { useAuth } from '../../context/auth';
import ArriveFlow from '../../features/visits/ArriveFlow';
import EmergencyButton from '../../features/visits/EmergencyButton';
import { savedJobs } from '../../features/visits/savedJobs';
import { useApiQuery } from '../../hooks/useApiQuery';
import { useTaxonomy } from '../../hooks/useTaxonomy';
import { useDocumentTitle, useT } from '../../i18n';
import { PageLoading } from '../../routes/guards';
import styles from '../../features/visits/Visits.module.css';

export default function Arrive() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const { t, te } = useT();
  const { skillName } = useTaxonomy();
  useDocumentTitle(t('visits.arrive'));
  const { data, error, status, loading } = useApiQuery(`/bookings/${encodeURIComponent(id)}`);
  const [started, setStarted] = useState(null); // the page stays with what it began with, also when the booking changes behind it
  if (loading && !started) return <PageLoading />;
  if (status === 404 || status === 400) return <EmptyState art="not-found" headingLevel={1} title={t('booking.detail.notFound')} description={t('booking.detail.notFoundText')} action={<Button to="/worker/jobs">{t('booking.detail.back')}</Button>} />;
  const saved = status === 0 ? savedJobs() : null;
  const offlineJob = saved?.userId === user._id ? saved.jobs.find((j) => j._id === id) : null;
  if (error && !offlineJob && !started) return <Alert tone="danger">{te(error)}</Alert>;

  const b = started?.job ?? data?.booking ?? offlineJob;
  const offline = started ? started.offline : !data;
  const can = (name) => b.visitActions?.includes(name);
  const list = params.get('list') === '1' && can('checklist');
  const back = `/worker/jobs/${id}`;
  const toBooking = <Button to={back} variant="secondary" icon={ArrowLeft}>{t('record.back')}</Button>;
  return (
    <div className={styles.page}>
      <Button to={back} variant="ghost" size="sm" icon={ArrowLeft}>{t('record.back')}</Button>
      <PageHeader
        eyebrow={<span>{t('booking.card.code')} <span dir="ltr" className="tabular">{b.code}</span></span>}
        title={t(list ? 'visits.list.title' : 'visits.arrive')}
        description={offline ? b.skill : skillName({ skillId: b.skillId, name: b.skillName })}
        actions={<EmergencyButton booking={b} />}
      />
      {started || offline || list || can('arrive') || can('add_code') ? (
        <ArriveFlow job={b} userId={user._id} offline={offline} onlyCode={can('add_code')} list={list} onBooking={() => setStarted((old) => old ?? { job: b, offline })}>{toBooking}</ArriveFlow>
      ) : (
        <EmptyState art="all-done" title={t('visits.title')} description={t('visits.flow.notNeeded')} action={toBooking} />
      )}
    </div>
  );
}
