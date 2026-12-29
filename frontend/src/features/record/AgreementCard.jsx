// "What you both agreed" at the top of the price section of a booking (Module 8): the version, its date, its seal and the way
// to the work record. No check runs here, so this card never says "nothing was changed": the record page does the check.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileCheck2, Hourglass, ScrollText, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useT } from '../../i18n';
import { DATE_TIME, LONG_DATE, recordPath } from './recordText';
import styles from './Record.module.css';

const YOUNG_MS = 60 * 1000; // a step younger than one minute is still being sealed (the server's check says the same)

function SealLine({ agreement: a }) {
  const { t, formatDate } = useT();
  const [openedAt] = useState(() => Date.now()); // agreed after the page was opened: young too
  const [Icon, text] = a.sealedAt ? [ShieldCheck, t('record.seal.sealed', { date: formatDate(a.sealedAt, DATE_TIME) })]
    : openedAt - Date.parse(a.agreedAt) < YOUNG_MS ? [Hourglass, t('record.seal.waiting')]
      : [TriangleAlert, t('record.steps.noSeal')];
  return <p className={styles.seal} data-testid="seal-line"><Icon size={18} aria-hidden="true" /> {text}</p>;
}

export default function AgreementCard({ booking: b, viewer }) {
  const { t, formatDate } = useT();
  if (b.agreement === undefined) return null; // an answer without the Module 8 fields
  const a = b.agreement;
  const open = ['requested', 'accepted'].includes(b.status);
  // an admin sees the record in the booking window itself; that page is only for the two people
  const hasLink = viewer !== 'admin' && (Boolean(a) || (b.record?.entries ?? 0) > 0);
  return (
    <div className={styles.card} data-testid="agreement-card">
      <h3 className={styles.cardTitle}><FileCheck2 size={20} aria-hidden="true" /> {t('record.agreement.title')}</h3>
      {a ? (
        <>
          <p className={styles.plain}>{t('record.agreement.version', { n: a.version, date: formatDate(a.agreedAt, LONG_DATE) })}</p>
          <SealLine key={a.version} agreement={a} />
          {b.terms?.status === 'proposed' && <p className={styles.muted}>{t('record.agreement.staysValid', { n: a.version })}</p>}
        </>
      ) : <p className={styles.plain}>{t(open ? 'record.agreement.none' : 'record.agreement.noneRecord')}</p>}
      {hasLink && <Link to={recordPath(viewer, b._id)} className={styles.link}><ScrollText size={20} aria-hidden="true" /> {t('record.open')}</Link>}
    </div>
  );
}
