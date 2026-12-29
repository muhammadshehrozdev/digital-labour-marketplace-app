// The card "Safety" on the page of a booking: the emergency button, "Tell the admin", and one's own messages with the answer of the admin.
import { ShieldAlert } from 'lucide-react';
import { Button } from '../../components/ui';
import { useT } from '../../i18n';
import EmergencyButton from './EmergencyButton';
import { REPORT_ICONS, tellAdminPath } from './visitText';
import styles from './Visits.module.css';

export function ReportLine({ report: r, children }) {
  const { t, formatDate } = useT();
  const Icon = REPORT_ICONS[r.kind];
  return (
    <li className={styles.day} data-testid="safety-report">
      <h3 className={styles.proof}><Icon size={18} aria-hidden="true" /> {t(`visits.report.kinds.${r.kind}`)}</h3>
      <p className={styles.muted}><span dir="ltr">{r.code}</span> · {formatDate(r.at, { dateStyle: 'medium', timeStyle: 'short' })} · {t(`visits.report.status.${r.status}`)}</p>
      {r.text && <p className={styles.words} dir="auto">{r.text}</p>}
      {r.reply && <p className={styles.strong}>{t(`visits.report.reply.${r.reply.code}`)}</p>}
      {r.reply?.note && <p className={styles.words} dir="auto">{r.reply.note}</p>}
      {children}
    </li>
  );
}

export default function SafetyReports({ booking: b, viewer }) {
  const { t } = useT();
  const reports = b.safetyReports ?? [];
  const canTell = b.visitActions?.includes('report');
  if (b.status !== 'accepted' && !canTell && reports.length === 0) return null;
  return (
    <section className={styles.section} aria-labelledby="safety-title" data-testid="safety-card">
      <h2 id="safety-title" className={styles.title}><ShieldAlert size={22} aria-hidden="true" /> {t('visits.report.cardTitle')}</h2>
      <div className={styles.actions}>
        {b.status === 'accepted' && <EmergencyButton booking={b} />}
        {canTell && <Button to={tellAdminPath(viewer, b._id)} variant="secondary" icon={ShieldAlert}>{t('visits.report.button')}</Button>}
      </div>
      {reports.length > 0 && (
        <>
          <p className={styles.strong}>{t('visits.report.mine')}</p>
          <ul className={styles.list}>{reports.map((r) => <ReportLine key={r._id} report={r} />)}</ul>
        </>
      )}
    </section>
  );
}
