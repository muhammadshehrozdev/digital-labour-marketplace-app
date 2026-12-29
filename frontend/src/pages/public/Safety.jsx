// /safety — what to look at before the work, for every trade, with the source of each sentence (Module 10). Public.
import { useState } from 'react';
import { ExternalLink, LifeBuoy, TriangleAlert } from 'lucide-react';
import { TradeArt } from '../../components/illustrations';
import { Alert, Button, PageHeader, RadioCardGroup, Skeleton } from '../../components/ui';
import EmergencyButton from '../../features/visits/EmergencyButton';
import { useSafetyMeta } from '../../features/visits/useSafetyMeta';
import { ITEM_ICONS } from '../../features/visits/visitText';
import ListenButton from '../../features/wage/ListenButton';
import { useTaxonomy } from '../../hooks/useTaxonomy';
import { useDocumentTitle, useT } from '../../i18n';
import styles from '../../features/visits/Visits.module.css';

const LOOKED_UP = '2026-12-28T12:00:00Z';

function Source({ source }) {
  const { t } = useT();
  const text = <span dir="auto">{t('safety.page.source', { title: source.title })}</span>;
  return source.url ? <a className={styles.link} href={source.url} target="_blank" rel="noopener noreferrer">{text} <ExternalLink size={14} aria-hidden="true" /></a> : <p className={styles.muted}>{text}</p>;
}

function Items({ ids, meta }) {
  const { t } = useT();
  return (
    <ul className={styles.cards}>
      {ids.map((id) => {
        const item = meta.items.find((i) => i.id === id);
        const Icon = ITEM_ICONS[id];
        return (
          <li key={id} className={styles.section} data-testid="safety-item">
            {item.important && <p className={styles.important}><TriangleAlert size={16} aria-hidden="true" /> {t('safety.page.important')}</p>}
            <p className={styles.bigLine}><span className={styles.bigIcon}><Icon size={30} aria-hidden="true" /></span> {t(`safety.items.${id}`)}</p>
            <ListenButton small build={(st) => st(`safety.items.${id}`)} />
            <Source source={meta.sources[item.source]} />
          </li>
        );
      })}
    </ul>
  );
}

export default function Safety() {
  const { t, te, formatDate } = useT();
  useDocumentTitle(t('safety.page.title'));
  const { meta, error } = useSafetyMeta();
  const { categories, skills, categoryLabel } = useTaxonomy();
  const [trade, setTrade] = useState(null);
  const own = meta && trade ? skills.filter((s) => s.category === trade && meta.skills[s.id]?.length) : [];
  return (
    <div className={styles.page}>
      <PageHeader title={t('safety.page.title')} description={t('safety.page.lead')} actions={<EmergencyButton />} />
      {error && <Alert tone="danger">{te(error)}</Alert>}
      {!meta && !error && <Skeleton variant="block" height={200} />}
      {meta && (
        <>
          <RadioCardGroup legend={t('safety.page.choose')} name="safety-trade" layout="tiles" value={trade} onChange={setTrade} assist="visits.trade"
            options={categories.map((c) => ({ value: c.id, title: categoryLabel(c.id), art: <TradeArt category={c.id} size={40} />, listenKey: 'help.option.requestSkill.any', listenParams: { name: categoryLabel(c.id) } }))} />
          {trade && (
            <section className={styles.page} style={{ paddingBlockEnd: 0 }} aria-labelledby="trade-title">
              <h2 id="trade-title" className={styles.title}>{categoryLabel(trade)}</h2>
              <Items ids={meta.trades[trade]} meta={meta} />
              {own.map((s) => (
                <div key={s.id} className={styles.page} style={{ paddingBlockEnd: 0 }}>
                  <h3 className={styles.title}>{t('safety.page.forSkill', { skill: s.name })}</h3>
                  <Items ids={meta.skills[s.id]} meta={meta} />
                </div>
              ))}
            </section>
          )}
          <section className={styles.section} aria-labelledby="first-help-title">
            <h2 id="first-help-title" className={styles.title}>{t('safety.emergency.helpTitle')}</h2>
            <ul className={styles.list}>{meta.firstHelp.map((h) => <li key={h.id}><p className={styles.strong}>{t(`safety.help.${h.id}.title`)}</p><Source source={meta.sources[h.source]} /></li>)}</ul>
            <p className={styles.muted}>{t('safety.page.noTraining')} {t('safety.page.checked', { date: formatDate(LOOKED_UP, { dateStyle: 'long' }) })}</p>
            <div className={styles.actions}><Button to="/help" variant="secondary" icon={LifeBuoy}>{t('safety.page.help')}</Button></div>
          </section>
        </>
      )}
    </div>
  );
}
