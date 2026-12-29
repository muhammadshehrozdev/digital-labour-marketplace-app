// "Is there a problem?" on the booking page (Module 9): one button when the server allows a report, and one line for every case.
import { Link } from 'react-router-dom';
import { ArrowRight, LifeBuoy, MessageCircleQuestion } from 'lucide-react';
import { Button } from '../../components/ui';
import { useT } from '../../i18n';
import { CaseState } from './CaseParts';
import { KIND_ICONS, NEW_KINDS, casePath, decisionText, kindText, problemPath } from './caseText';
import { useMoney } from './useMoney';
import styles from './Cases.module.css';

export default function CaseCard({ booking: b, viewer }) {
  const { t, formatDate } = useT();
  const money = useMoney();
  const cases = b.cases ?? [];
  const canReport = (b.caseActions?.open ?? []).length > 0;
  if (!canReport && cases.length === 0) return null;
  return (
    <section className={styles.section} aria-labelledby="case-title">
      <h2 id="case-title" className={styles.title}><LifeBuoy size={20} aria-hidden="true" /> {t('cases.card.title')}</h2>
      {canReport && <p className={styles.plain}>{t('cases.card.lead')}</p>}
      {cases.length > 0 && (
        <ul className={styles.list}>
          {cases.map((c) => {
            const Icon = KIND_ICONS[c.kind];
            const mustAnswer = c.needsMe && c.openedBy !== viewer && !c.answered;
            return (
              <li key={c._id} className={[styles.row, c.needsMe && styles.mustAct].filter(Boolean).join(' ')}>
                <p className={styles.rowTop}><Icon size={20} aria-hidden="true" /> {kindText(t, c.kind)}</p>
                {/* an old kind: the box of the dispute on the same page already says the decision */}
                {c.decision && NEW_KINDS.includes(c.kind) ? <p className={styles.strong}>{decisionText(t, money, c.decision)}</p> : <CaseState c={c} viewer={viewer} />}
                <p className={styles.muted}>{t(c.openedBy === viewer ? 'cases.card.byYou' : 'cases.card.byOther', { date: formatDate(c.openedAt) })} · <span dir="ltr">{c.code}</span></p>
                <Link to={casePath(viewer, b._id, c._id)} className={styles.link}>
                  {t(mustAnswer ? 'cases.card.answer' : 'cases.card.open')}<span className="visually-hidden">: {kindText(t, c.kind)}</span> <ArrowRight size={18} aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {canReport && <div className={styles.actions}><Button to={problemPath(viewer, b._id)} variant="secondary" icon={MessageCircleQuestion}>{t('cases.report')}</Button></div>}
    </section>
  );
}
