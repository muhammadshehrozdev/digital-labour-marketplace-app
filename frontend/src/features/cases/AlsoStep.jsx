// "Did you also say this?" (Module 9): one sentence that the website is not sure about. The person says Yes or No; nothing is chosen in
// advance, both answers are equally big, and only a Yes puts the sentence into the list of the next step.
import { Check, X } from 'lucide-react';
import { RadioCardGroup } from '../../components/ui';
import { useT } from '../../i18n';
import { spokenRupees } from '../wage/wageText';
import { HearIt } from './CaseParts';
import { CLAIM_ICONS, claimText } from './caseText';
import { useMoney } from './useMoney';
import styles from './Cases.module.css';

const ICONS = { yes: Check, no: X };

export default function AlsoStep({ question, name, value, onChange, error }) {
  const { t } = useT();
  const money = useMoney();
  const Icon = CLAIM_ICONS[question.kind];
  const text = claimText(t, money, question);
  return (
    <>
      <div className={styles.claim} data-testid="also">
        <p className={`${styles.claimLine} ${styles.alsoLine}`}><span className={styles.claimIcon}><Icon size={26} aria-hidden="true" /></span> {text}</p>
        <div className={styles.actions}><HearIt what={text} build={(tt) => `${tt('cases.also.title')} ${claimText(tt, spokenRupees(tt), question)}`} /></div>
      </div>
      <p className={styles.plain}>{t('cases.also.hint')}</p>
      <RadioCardGroup legend={<span className="visually-hidden">{t('cases.also.title')} {text}</span>} name={name} value={value} onChange={onChange} error={error} columns={2} assist="cases.also" listen="caseAlso"
        options={['yes', 'no'].map((v) => ({ value: v, title: t(`cases.also.${v}`), icon: ICONS[v] }))} />
    </>
  );
}
