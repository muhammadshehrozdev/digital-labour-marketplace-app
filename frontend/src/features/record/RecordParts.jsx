// The parts of a work record that the two people and the admins see (Module 8): the result of the check in one plain line (an
// icon and words, never colour alone), what was agreed, and every step with its date and its short code.
import { CircleDashed, FileCheck2, History, Hourglass, ListChecks, RefreshCw, ShieldAlert, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Badge, Button } from '../../components/ui';
import { useT } from '../../i18n';
import ListenButton from '../wage/ListenButton';
import { conditionWords, insideSentence, priceLine, rupees } from '../wage/wageText';
import AgreementLines from './AgreementLines';
import { DATE_TIME, LONG_DATE, factsOfContent, problemWords, spokenAgreement, stepDetail, stepTitle } from './recordText';
import styles from './Record.module.css';

const LOOK = { sealed: ShieldCheck, waiting: Hourglass, incomplete: TriangleAlert, changed: ShieldAlert };

export function RecordCheck({ check, onReload, busy }) {
  const { t } = useT();
  const old = check.before.length > 0;
  const key = { sealed: 'record.seal.ok', waiting: 'record.seal.waiting', incomplete: 'record.seal.incomplete', changed: 'record.seal.changed' }[check.state] ?? (old ? 'record.seal.before' : 'record.none');
  const Icon = LOOK[check.state] ?? (old ? History : CircleDashed);
  return (
    <div className={styles.check} data-testid="record-check" data-state={check.state} role="status">
      <Icon size={32} aria-hidden="true" />
      <div className={styles.checkText}>
        <p className={styles.checkLine}>{t(key, { parts: problemWords(t, check.problems) })}</p>
        {old && key !== 'record.seal.before' && <p className={styles.muted}>{t('record.seal.before')}</p>}
        {onReload && <Button size="sm" variant="secondary" icon={RefreshCw} loading={busy} onClick={onReload} data-print="hide">{t('record.reload')}</Button>}
      </div>
    </div>
  );
}

// content: the content of an `agreement` step (what was sealed), or the booking page's `agreement` for an admin
export function Agreed({ content, version, agreedAt, offeredBy, agreedBy, headingLevel: H = 'h2' }) {
  const { t, formatDate, formatNumber } = useT();
  const money = (n) => rupees(t, formatNumber, n);
  const facts = factsOfContent(content);
  const terms = { ...content.conditions, ...content.price, duration: content.when?.duration };
  const roles = [offeredBy, agreedBy].every((r) => ['customer', 'worker'].includes(r));
  const words = conditionWords(t, money, terms, { category: facts.category });
  return (
    <section className={styles.section} aria-labelledby="agreed-title">
      <H id="agreed-title" className={styles.sectionTitle}><FileCheck2 size={20} aria-hidden="true" /> {t('record.agreement.title')}</H>
      {version && agreedAt && <p className={styles.plain}>{t('record.agreement.version', { n: version, date: formatDate(agreedAt, LONG_DATE) })}</p>}
      <AgreementLines facts={facts} relative={false} />
      {Number.isFinite(terms.amount) && <p className={styles.checkLine}>{priceLine(t, money, terms)}</p>}
      {words.length > 0 && <p className={styles.plain}>{words.join(' ')}</p>}
      {terms.note && <p className={styles.plain} dir="auto">{t('wage.readBack.note', { note: terms.note })}</p>}
      {content.people && <p className={styles.plain}>{t('record.agreement.people', { worker: insideSentence(content.people.worker?.name) || t('common.empty'), customer: insideSentence(content.people.customer?.name) || t('common.empty') })}</p>}
      {roles && <p className={styles.muted}>{t('record.agreement.pressed', { offered: t(`wage.terms.by.${offeredBy}`), agreed: t(`wage.terms.by.${agreedBy}`) })}</p>}
      <div data-print="hide"><ListenButton label={t('record.agreement.hearAll')} written={facts.description} build={(spokenT, lang) => spokenAgreement(spokenT, lang, facts, terms, { intro: 'record.agreement.spokenAgreed', relative: false })} /></div>
      <p className={styles.muted}>{t('record.agreement.notLegal')}</p>
    </section>
  );
}

export function RecordSteps({ entries, headingLevel: H = 'h2' }) {
  const { t, formatDate, formatNumber } = useT();
  const money = (n) => rupees(t, formatNumber, n);
  return (
    <section className={styles.section} aria-labelledby="steps-title">
      <H id="steps-title" className={styles.sectionTitle}><ListChecks size={20} aria-hidden="true" /> {t('record.steps.title')}</H>
      <ol className={styles.steps}>
        {entries.map((e, i) => {
          const detail = stepDetail(t, money, e);
          return (
            <li key={`${e.n}-${i}`} className={styles.step} data-sealed={e.sealed}>
              <span className={styles.muted}>{t('record.steps.number', { n: e.n ?? '' })}{e.eventAt && ` · ${formatDate(e.eventAt, DATE_TIME)}`}</span>
              <span className={styles.stepTop}>
                <strong>{stepTitle(t, e)}</strong>
                {e.sealed ? <ShieldCheck size={16} aria-hidden="true" /> : <Badge tone="warning" icon={TriangleAlert}>{t('record.steps.noSeal')}</Badge>}
              </span>
              {detail && <span>{detail}</span>}
              {e.code && <span className={`${styles.code} tabular`}>{t('record.steps.code', { code: '' })}<bdi dir="ltr">{e.code}</bdi></span>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
