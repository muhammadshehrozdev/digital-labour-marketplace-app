// Module 7: why a worker stands where they stand in "Best match": the place, the reasons, "Good to know", "See all points"
// and "Hear why". Words only: the server sends no score, weight or contribution to a customer.
import { ListChecks, Sprout } from 'lucide-react';
import { Badge } from '../../components/ui';
import { useTaxonomy } from '../../hooks/useTaxonomy';
import { useT } from '../../i18n';
import HearWhy from './HearWhy';
import { EFFECT_ICONS, pointIcon, pointText } from './matchText';
import styles from './Jobs.module.css';

export function MatchPlace({ match }) {
  const { t, formatNumber } = useT();
  return (
    <div className={styles.place} data-testid="match-place">
      <p className={styles.placeLine}>
        <strong>{t('jobs.match.place', { n: formatNumber(match.place) })}</strong>
        {match.newWorkerPlace && <Badge tone="accent" icon={Sprout}>{t('jobs.match.newBadge')}</Badge>}
      </p>
      {match.newWorkerPlace && <p className={styles.muted}>{t('jobs.match.newPlace')}</p>}
    </div>
  );
}

function PointList({ title, name, points, className }) {
  const { t } = useT();
  const { skillName } = useTaxonomy();
  return (
    <div className={styles.points}>
      <p className={styles.pointsTitle} aria-hidden="true">{title}</p>
      <ul className={[styles.reasons, className].filter(Boolean).join(' ')} aria-label={`${title}: ${name}`}>
        {points.map((p) => {
          const Icon = pointIcon(p.code);
          return <li key={p.code}><Icon size={16} aria-hidden="true" /> <span>{pointText(t, p, skillName)}</span></li>;
        })}
      </ul>
    </div>
  );
}

function AllPoints({ factors, name }) {
  const { t } = useT();
  const { skillName } = useTaxonomy();
  return (
    <details className={styles.how}>
      <summary><ListChecks size={18} aria-hidden="true" /> <span>{t('jobs.match.details')}<span className="visually-hidden">: {name}</span></span></summary>
      <table className={styles.table}>
        <thead><tr><th scope="col">{t('jobs.match.table.point')}</th><th scope="col">{t('jobs.match.table.effect')}</th></tr></thead>
        <tbody>
          {factors.map((f) => {
            const Icon = EFFECT_ICONS[f.effect];
            return (
              <tr key={f.key} data-factor={f.key}>
                <th scope="row"><span className={styles.pointName}>{t(`jobs.match.factor.${f.key}`)}</span><span className={styles.pointFact}>{pointText(t, f.fact, skillName)}</span></th>
                <td><span className={styles.effect} data-effect={f.effect}>{Icon && <Icon size={16} aria-hidden="true" />} {t(`jobs.match.effect.${f.effect}`)}</span></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}

export default function MatchReasons({ match, name }) {
  const { t } = useT();
  return (
    <>
      <PointList title={t('jobs.match.why')} name={name} points={match.reasons} />
      {match.goodToKnow.length > 0 && <PointList title={t('jobs.match.goodToKnow')} name={name} points={match.goodToKnow} className={styles.toKnow} />}
      <div className={styles.matchControls}>
        <HearWhy match={match} name={name} />
        <AllPoints factors={match.factors} name={name} />
      </div>
    </>
  );
}
