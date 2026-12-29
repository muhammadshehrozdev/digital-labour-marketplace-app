// The days of work of one booking: arrived, finished, how long, and how the arrival is known. The hours are information only.
import { BadgeCheck } from 'lucide-react';
import { useT } from '../../i18n';
import { dayWords } from '../booking/bookingText';
import { PROOF_ICONS, clock, clockAndDay, isProven, timeAtWork } from './visitText';
import styles from './Visits.module.css';

function Day({ day: d, viewer, children }) {
  const { t, formatDate } = useT();
  const Icon = isProven(d) ? BadgeCheck : PROOF_ICONS[d.proof];
  const long = timeAtWork(d);
  const late = (part) => part?.late && <p className={styles.muted}>{t('visits.days.late', { phone: clockAndDay(formatDate, part.pressedAt), ours: clockAndDay(formatDate, part.at) })}</p>;
  return (
    <li className={styles.day} data-testid="visit-day" data-proof={d.proof}>
      <h3 className={styles.dayTitle}>{dayWords(t, formatDate, d.day)}</h3>
      <p className={styles.facts}>
        <span>{t('visits.days.arrived', { time: clock(formatDate, d.pressedAt) })}</span>
        <span>{d.end ? t('visits.days.finished', { time: clock(formatDate, d.end.pressedAt) }) : t(d.open ? 'visits.days.going' : 'visits.days.finishedUnknown')}</span>
        {!d.open && <span>{long ? t('visits.days.hours', long) : t('visits.days.hoursUnknown')}</span>}
      </p>
      <p className={styles.proof}><Icon size={18} aria-hidden="true" /> {t(`visits.proof.${d.proof}`)}</p>
      {!isProven(d) && d.customerSays?.here === false && <p className={styles.plain}>{t('visits.said.no')}</p>}
      {viewer !== 'customer' && d.place && d.proof !== 'place' && <p className={styles.muted}>{t(`visits.place.${d.place}`)}</p>}
      {late(d)}
      {late(d.end)}
      {children}
    </li>
  );
}

// extra(day): more lines (the admin's page)
export default function DaysList({ days, viewer, extra }) {
  const { t } = useT();
  if (!days?.length) return null;
  return (
    <>
      <ul className={styles.days} aria-label={t('visits.days.title')}>{[...days].reverse().map((d) => <Day key={d.day} day={d} viewer={viewer}>{extra?.(d)}</Day>)}</ul>
      <p className={styles.muted}>{t('visits.days.info')}</p>
    </>
  );
}
