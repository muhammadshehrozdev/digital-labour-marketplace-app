// Admin only (Module 7): the numbers behind "Best match" for one job: the method and its weights, and for every worker the
// nine values, the contributions and the score (GET /api/admin/job-requests/:id/matching). Read-only.
import { useState } from 'react';
import { Alert, Badge, Button, Skeleton } from '../../components/ui';
import { useApiQuery } from '../../hooks/useApiQuery';
import { useT } from '../../i18n';
import styles from './Jobs.module.css';

const METHODS = ['live', 'formula', 'trained'];
const four = (x) => x.toFixed(4);
const signed = (x) => `${x < 0 ? '−' : '+'}${Math.abs(x).toFixed(4)}`;

function NumbersTable({ data }) {
  const { t, formatNumber } = useT();
  const keys = Object.keys(data.weights);
  const row = (label, values, name) => (
    <tr data-row={name}>
      <th scope="row" colSpan={2}>{label}</th>
      {keys.map((k) => <td key={k} className="tabular" dir="ltr">{four(values[k])}</td>)}
      <td />
    </tr>
  );
  return (
    <div className={styles.tableWrap} role="region" tabIndex={0} aria-label={t('jobs.match.admin.table')}>
      <table className={[styles.table, styles.numbers].join(' ')}>
        <caption className="visually-hidden">{t('jobs.match.admin.table')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('jobs.match.admin.place')}</th>
            <th scope="col">{t('jobs.match.admin.worker')}</th>
            {keys.map((k) => <th key={k} scope="col">{t(`jobs.match.factor.${k}`)}</th>)}
            <th scope="col">{t('jobs.match.admin.score')}</th>
          </tr>
        </thead>
        <tbody>
          {row(t('jobs.match.admin.weights'), data.weights, 'weights')}
          {row(t('jobs.match.admin.means'), data.means, 'means')}
          {data.workers.map((w) => (
            <tr key={w.workerIdCode} data-worker={w.workerIdCode}>
              <td className="tabular">{formatNumber(w.place)}<span className={styles.pointFact}>{t('jobs.match.admin.group', { n: w.group })}</span></td>
              <th scope="row">
                <span dir="auto">{w.name}</span><span className={styles.pointFact} dir="ltr">{w.workerIdCode}</span>
                {w.newWorkerPlace && <Badge tone="accent">{t('jobs.match.admin.newPlace')}</Badge>}
              </th>
              {keys.map((k) => <td key={k} className="tabular" dir="ltr">{four(w.values[k])}<span className={styles.pointFact}>{signed(w.contributions[k])}</span></td>)}
              <td className="tabular" dir="ltr"><strong>{four(w.score)}</strong></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function MatchingNumbers({ jobId }) {
  const { t, te } = useT();
  const [method, setMethod] = useState('live');
  const { data, error } = useApiQuery(`/admin/job-requests/${encodeURIComponent(jobId)}/matching`, { method }, { keepPrevious: true });
  return (
    <section className={styles.summary} data-testid="matching-numbers" aria-labelledby="matching-numbers-title">
      <h3 id="matching-numbers-title" className={styles.cardTitle}>{t('jobs.match.admin.title')}</h3>
      <p className={styles.notice}>{t('jobs.match.admin.note')}</p>
      <div className={styles.actions} role="group" aria-label={t('jobs.match.admin.choose')}>
        {METHODS.map((m) => <Button key={m} size="sm" variant={m === method ? 'primary' : 'secondary'} aria-pressed={m === method} onClick={() => setMethod(m)}>{t(`jobs.match.admin.${m}`)}</Button>)}
      </div>
      {error && <Alert tone="danger">{te(error)}</Alert>}
      {!data && !error && <Skeleton variant="block" height={160} />}
      {data && (
        <>
          <div className={styles.numbersHead} aria-live="polite">
            <p>{t('jobs.match.admin.method', { method: data.method, kind: t(`jobs.match.admin.kind.${data.kind}`) })}{data.modelId && <> {t('jobs.match.admin.model', { model: data.modelId })}</>}</p>
            <Badge tone={data.live ? 'success' : 'neutral'}>{t(data.live ? 'jobs.match.admin.isLive' : 'jobs.match.admin.notLive')}</Badge>
          </div>
          {data.workers.length === 0 ? <p className={styles.muted}>{t('jobs.match.admin.empty')}</p> : (
            <>
              <p className={styles.muted}>{t('jobs.match.admin.considered', { count: data.considered })}{data.considered > data.workers.length && <> {t('jobs.match.admin.first', { count: data.workers.length })}</>} {t('jobs.match.admin.how')}</p>
              <NumbersTable data={data} />
            </>
          )}
        </>
      )}
    </section>
  );
}
