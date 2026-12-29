// Small parts of the case screens (Module 9): the state in one line, what one person said, the decision, "what happens now".
import { Gavel, Info } from 'lucide-react';
import { Alert, Button } from '../../components/ui';
import { useT } from '../../i18n';
import ListenButton from '../wage/ListenButton';
import { spokenRupees } from '../wage/wageText';
import { CLAIM_ICONS, STANCE_ICONS, byVoice, claimText, decisionText, stateLine, stateLook } from './caseText';
import { useMoney } from './useMoney';
import styles from './Cases.module.css';

// The cards could not be loaded: say it and try again, never a page that waits forever.
export function OptionsError({ error, retry }) {
  const { t, te } = useT();
  return error && <Alert tone="danger" action={<Button size="sm" variant="secondary" onClick={retry}>{t('common.tryAgain')}</Button>}>{te(error)}</Alert>;
}

// "Hear it" with the name of what is read (for a screen reader).
export function HearIt({ what, build, written }) {
  const { t } = useT();
  return <ListenButton small build={build} written={written} label={<>{t('cases.page.hear')}<span className="visually-hidden">: {what}</span></>} />;
}

export function CaseState({ c, viewer }) {
  const { t, formatDate } = useT();
  const [key, date] = stateLine(c, viewer);
  const Icon = stateLook(key).icon;
  return <p className={styles.rowTop} data-testid="case-state"><Icon size={20} aria-hidden="true" /> {t(key, { date: date ? formatDate(date) : '' })}</p>;
}

export function ClaimLines({ claims, speaker = null }) {
  const { t } = useT();
  const money = useMoney();
  return (
    <ul className={styles.said}>
      {claims.map((c) => { const Icon = CLAIM_ICONS[c.kind]; return <li key={c.kind}><Icon size={20} aria-hidden="true" /> <span>{claimText(t, money, c, speaker)}</span></li>; })}
    </ul>
  );
}

// What one person said: agree or not, the sentences, the own words. speaker: the role, when somebody else reads it.
export function Said({ part, title, speaker = null, children }) {
  const { t } = useT();
  const Stance = STANCE_ICONS[part.stance];
  const build = (tt) => [title.spoken ? title.spoken(tt) : null, part.stance ? tt(`cases.answer.${part.stance}`) : null, ...part.claims.map((c) => claimText(tt, spokenRupees(tt), c, speaker))].filter(Boolean).join('. ');
  return (
    <section className={styles.section} aria-label={title.text}>
      <h2 className={styles.title}>{title.text}</h2>
      {Stance && <p className={styles.rowTop}><Stance size={20} aria-hidden="true" /> {t(`cases.answer.${part.stance}`)}</p>}
      {part.claims.length > 0 ? <ClaimLines claims={part.claims} speaker={speaker} /> : part.text && <p className={styles.muted}>{t('cases.page.onlyWords')}</p>}
      {part.confirmed === false && part.claims.length > 0 && <p className={styles.muted}>{t('cases.page.fromNote')}</p>}
      {byVoice(part) && <p className={styles.plain}>{t('cases.page.byVoice')}</p>}
      {part.text && <p className={styles.words} dir="auto">{part.text}</p>}
      <HearIt what={title.text} build={build} written={part.text} />
      {children}
    </section>
  );
}

export function Decision({ c }) {
  const { t, formatDate } = useT();
  const money = useMoney();
  const words = decisionText(t, money, c.decision);
  return (
    <section className={styles.section} aria-label={words} data-testid="case-decision">
      <h2 className={styles.title}><Gavel size={20} aria-hidden="true" /> {words}</h2>
      {c.decision.note && <div><p className={styles.muted}>{t('cases.page.adminNote')}</p><p className={styles.words} dir="auto">{c.decision.note}</p></div>}
      <p className={styles.muted}>{t('cases.page.decidedOn', { date: formatDate(c.decision.at) })}</p>
      <p className={styles.notice}><Info size={18} aria-hidden="true" /> {t('cases.noMoney')}</p>
      <HearIt what={words} build={(tt) => `${decisionText(tt, spokenRupees(tt), c.decision)}. ${tt('cases.noMoney')}`} written={c.decision.note} />
    </section>
  );
}

export function WhatNext({ days, photos }) {
  const { t } = useT();
  const lines = [['other', { days }], ['adminReads'], ['talk'], ...(photos ? [['photos']] : [])];
  return (
    <section className={styles.section} aria-label={t('cases.next.title')}>
      <h2 className={styles.title}>{t('cases.next.title')}</h2>
      <ol className={styles.next}>{lines.map(([key, params]) => <li key={key}>{t(`cases.next.${key}`, params)}</li>)}</ol>
      <HearIt what={t('cases.next.title')} build={(tt) => lines.map(([key, params]) => tt(`cases.next.${key}`, params)).join(' ')} />
    </section>
  );
}
