// The app was opened without internet, so it cannot ask who is logged in: the jobs that this phone has saved, with "I have arrived" and
// "Finished for today" (both go into the phone and are sent later), and Emergency. The guards show it instead of the login page.
import { useState } from 'react';
import { ArrowLeft, MapPin, MapPinCheck, WifiOff } from 'lucide-react';
import { TradeArt } from '../../components/illustrations';
import { Button, PageHeader } from '../../components/ui';
import { retryAll } from '../../features/app/connectivity';
import { DAY_ICON, SLOT_ICONS, dayWords, pktDay } from '../../features/booking/bookingText';
import ArriveFlow from '../../features/visits/ArriveFlow';
import EmergencyButton from '../../features/visits/EmergencyButton';
import { QueueNotices } from '../../features/visits/QueueSender';
import { EndDay } from '../../features/visits/WorkerVisit';
import { savedJobs } from '../../features/visits/savedJobs';
import { keep, useVisitQueue } from '../../features/visits/visitQueue';
import { useDocumentTitle, useT } from '../../i18n';
import styles from '../../features/visits/Visits.module.css';

function Job({ job, userId, onArrive }) {
  const { t, formatDate } = useT();
  const waiting = useVisitQueue(userId).filter((e) => !e.refused && e.bookingId === job._id);
  const arrived = job.lastDay === pktDay() || waiting.some((e) => e.kind === 'check-in');
  const ended = waiting.some((e) => e.kind === 'day-end');
  const Slot = SLOT_ICONS[job.timeSlot] ?? SLOT_ICONS.any;
  return (
    <li className={styles.section} data-testid="saved-job">
      <h3 className={styles.title}><TradeArt category={job.category} size={40} /> {job.skill}</h3>
      <p className={styles.facts}>
        <span><DAY_ICON size={18} aria-hidden="true" /> {dayWords(t, formatDate, job.preferredDate)}</span>
        <span><Slot size={18} aria-hidden="true" /> {t(`booking.slot.${job.timeSlot}`)}</span>
        <span><MapPin size={18} aria-hidden="true" /> <span dir="auto">{job.area}</span></span>
      </p>
      <p className={styles.muted}>{t('booking.card.code')} <span dir="ltr" className="tabular">{job.code}</span></p>
      <div className={styles.actions}>
        {!arrived && <Button size="lg" icon={MapPinCheck} onClick={onArrive}>{t('visits.arrive')}</Button>}
        {arrived && !ended && <EndDay booking={job} userId={userId} keepOnly={(entry) => keep(userId, entry)} />}
      </div>
    </li>
  );
}

export default function SavedJobs() {
  const { t } = useT();
  useDocumentTitle(t('visits.offline.title'));
  const [saved] = useState(savedJobs);
  const [arriving, setArriving] = useState(null);
  return (
    <div className={styles.page} data-testid="offline-page">
      <PageHeader title={arriving ? t('visits.arrive') : t('visits.offline.title')} description={arriving ? arriving.skill : t('visits.offline.lead')} actions={<EmergencyButton booking={arriving ?? saved.jobs[0]} />} />
      <QueueNotices userId={saved.userId} />
      {arriving ? (
        <ArriveFlow job={arriving} userId={saved.userId} offline><Button variant="secondary" icon={ArrowLeft} onClick={() => setArriving(null)}>{t('visits.offline.jobs')}</Button></ArriveFlow>
      ) : (
        <>
          <h2 className={styles.title}>{t('visits.offline.jobs')}</h2>
          <ul className={styles.cards}>{saved.jobs.map((j) => <Job key={j._id} job={j} userId={saved.userId} onArrive={() => setArriving(j)} />)}</ul>
          <div className={styles.actions}><Button variant="secondary" icon={WifiOff} onClick={retryAll}>{t('visits.offline.again')}</Button></div>
        </>
      )}
    </div>
  );
}
