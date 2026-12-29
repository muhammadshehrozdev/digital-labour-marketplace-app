// Admin: the card "Arrival and safety" of one booking (Module 10), on the page of a case and in the booking window. It stands NEXT TO the claim
// table and changes nothing in it. It says how each arrival is known and what that can and cannot say; something missing is held against nobody.
import { MapPinCheck } from 'lucide-react';
import { Alert } from '../../components/ui';
import { useT } from '../../i18n';
import DaysList from './DaysList';
import { ReportLine } from './SafetyReports';
import { clock, clockAndDay, isProven } from './visitText';
import styles from './Visits.module.css';

function DayExtra({ day: d }) {
  const { t, formatDate } = useT();
  const not = (d.checklist?.answers ?? []).filter((a) => a.answer === 'not_possible').map((a) => t(`safety.items.${a.item}`));
  return (
    <>
      {d.by === 'customer' && <p className={styles.muted}>{t('visits.admin.card.byCustomer')}</p>}
      {isProven(d) && d.provenAt && d.provenAt !== d.at && <p className={styles.muted}>{t('visits.admin.card.provenLater', { time: clockAndDay(formatDate, d.provenAt) })}</p>}
      {d.noCode && <p className={styles.muted}>{t(`visits.admin.card.noCode.${d.noCode}`)}</p>}
      {d.customerSays?.noAt && d.customerSays.here && <p className={styles.muted}>{t('visits.admin.card.saidNoAt', { time: clock(formatDate, d.customerSays.noAt) })}</p>}
      {d.checklist && <p className={styles.muted}>{not.length > 0 ? t('visits.admin.card.listNot', { items: not.join(' ') }) : t('visits.admin.card.listDone')}</p>}
    </>
  );
}

export default function AdminVisitCard({ booking: b, headingLevel: H = 'h2' }) {
  const { t, formatDate } = useT();
  const { visit: v, visitRecord: record } = b;
  const reports = b.safetyReports ?? [];
  if (v === undefined || (!v && reports.length === 0)) return null; // an answer without these fields, or an old booking with nothing to say
  const date = (value) => ({ date: clockAndDay(formatDate, value) });
  return (
    <section className={styles.section} aria-labelledby="visit-card-title" data-testid="admin-visit">
      <H id="visit-card-title" className={styles.title}><MapPinCheck size={20} aria-hidden="true" /> {t('visits.admin.card.title')}</H>
      {!v && <p className={styles.muted}>{t('visits.admin.card.old')}</p>}
      {v && (
        <>
          <p className={styles.notice}>{t('visits.admin.card.explain')}</p>
          {record && record.state !== 'none' && <Alert tone={['changed', 'incomplete'].includes(record.state) ? 'danger' : 'info'}>{t(`visits.admin.card.record.${record.state}`)}</Alert>}
          {v.days.length === 0 && <p className={styles.plain}>{t('visits.admin.card.noDay')}</p>}
          <DaysList days={v.days} viewer="admin" extra={(d) => <DayExtra day={d} />} />
          <ul className={styles.list}>
            <li className={styles.plain}>{v.codeShownAt ? t('visits.admin.card.shown', date(v.codeShownAt)) : t('visits.admin.card.notShown')}</li>
            <li className={styles.plain}>{t('visits.admin.card.tries', { count: v.wrongTries })}</li>
            <li className={styles.plain}>{v.placeSavedAt ? t('visits.admin.card.placeSaved', date(v.placeSavedAt)) : t('visits.admin.card.noPlace')}{v.placeDeletedAt && ` ${t('visits.admin.card.placeDeleted', date(v.placeDeletedAt))}`}</li>
          </ul>
        </>
      )}
      {reports.length > 0 && (
        <>
          <p className={styles.strong}>{t('visits.admin.card.reports')}</p>
          <ul className={styles.list}>{reports.map((r) => <ReportLine key={r._id} report={r}><p className={styles.muted}>{t(`visits.admin.from.${r.role}`, { name: b[r.role]?.name ?? '' })}</p></ReportLine>)}</ul>
        </>
      )}
    </section>
  );
}
