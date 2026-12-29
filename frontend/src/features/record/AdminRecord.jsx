// The work record inside the admin's booking drawer (Module 8): the check, every step, and the photos. A photo can be opened only
// while a dispute is open or a report waits (the server decides), and every look is written to the audit log.
import { Camera } from 'lucide-react';
import { Alert, Skeleton } from '../../components/ui';
import { useApiQuery } from '../../hooks/useApiQuery';
import { useT } from '../../i18n';
import { PhotoStages } from './PhotosCard';
import { RecordCheck, RecordSteps } from './RecordParts';
import styles from './Record.module.css';

export default function AdminRecord({ bookingId }) {
  const { t, te } = useT();
  const { data, error, loading } = useApiQuery(`/bookings/${encodeURIComponent(bookingId)}/record`);
  const r = data?.record;
  return (
    <section className={styles.form} aria-labelledby="admin-record">
      <h3 id="admin-record" className={styles.cardTitle}>{t('record.title')}</h3>
      {error && <Alert tone="danger">{te(error)}</Alert>}
      {loading && <Skeleton variant="block" height={120} />}
      {r && (
        <>
          <RecordCheck check={r.check} />
          {r.photos.length > 0 && (
            <section className={styles.form} aria-labelledby="admin-photos">
              <h4 id="admin-photos" className={styles.cardTitle}><Camera size={18} aria-hidden="true" /> {t('record.photos.title')}</h4>
              {r.photos.some((p) => p.canSee) && <p className={styles.muted}>{t('record.admin.logged')}</p>}
              <PhotoStages photos={r.photos} bookingId={bookingId} viewer="admin" headingLevel="h5" />
            </section>
          )}
          {r.entries.length > 0 && <RecordSteps entries={r.entries} headingLevel="h4" />}
        </>
      )}
    </section>
  );
}
