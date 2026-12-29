// "Did we understand you right?" (Module 9): one card per sentence. The person takes out what he did not say, writes or changes an amount,
// and adds what is missing. What he leaves here is what he says.
import { useState } from 'react';
import { Check, Plus, WalletCards, X } from 'lucide-react';
import { Button, Dialog, MaskedField, RadioCardGroup } from '../../components/ui';
import { useT } from '../../i18n';
import { formatRupees } from '../../utils/masks';
import { amountOf } from '../wage/wageLogic';
import { spokenRupees } from '../wage/wageText';
import { HearIt } from './CaseParts';
import { CLAIM_ICONS, claimText } from './caseText';
import { useMoney } from './useMoney';
import styles from './Cases.module.css';

const AMOUNT_MAX = 5000000;

// claim: change the amount of this one; without it: choose something to add from `kinds`
function ClaimDialog({ claim = null, kinds = [], values, speaker, onSave, onClose }) {
  const { t, formatNumber } = useT();
  const [kind, setKind] = useState(claim?.kind ?? null);
  const [amount, setAmount] = useState(claim?.amount ? formatRupees(String(claim.amount)) : '');
  const [who, setWho] = useState(null);
  const [errors, setErrors] = useState({});
  const save = () => {
    const rupees = values[kind] === 'amount' ? amountOf(amount) : null;
    const found = {};
    if (!kind) found.kind = 'cases.step.choose';
    if (rupees > AMOUNT_MAX) found.amount = { code: 'CASE_AMOUNT_INVALID', params: { max: formatNumber(AMOUNT_MAX) } };
    setErrors(found);
    if (Object.keys(found).length === 0) onSave({ kind, amount: rupees, who: values[kind] === 'who' ? who : null });
  };
  const title = t(claim ? (claim.amount ? 'cases.changeAmount' : 'cases.addAmount') : 'cases.add');
  return (
    <Dialog open onClose={onClose} title={title} footer={<><Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button><Button icon={Check} onClick={save}>{t(claim ? 'cases.saveAmount' : 'cases.addThis')}</Button></>}>
      <div className={styles.dialogBody}>
        {!claim && (
          <RadioCardGroup legend={t('cases.whichThing')} name="claim-kind" layout="tiles" value={kind} onChange={setKind} error={errors.kind} assist="cases.add" listen="caseCard"
            options={kinds.map((k) => ({ value: k, title: t(`cases.claim.${k}`), icon: CLAIM_ICONS[k] }))} />
        )}
        {values[kind] === 'amount' && <MaskedField mask="rupees" prefix="Rs" max={AMOUNT_MAX} label={t('cases.amount')} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} error={errors.amount} assist="cases.amount" />}
        {values[kind] === 'who' && (
          <RadioCardGroup legend={t('cases.whoCancelled')} name="claim-who" layout="tiles" value={who} onChange={setWho} assist="cases.who" listen="caseWho"
            options={['me', 'other'].map((w) => ({ value: w, title: speaker ? t(`cases.admin.who.${(w === 'me') === (speaker === 'worker') ? 'worker' : 'customer'}`) : t(`cases.whoOption.${w}`) }))} />
        )}
      </div>
    </Dialog>
  );
}

// speaker: only when an admin corrects the sentences of this person.
// claims: what stands there now; onRemove(claim), onSet(claim); values: kind -> 'amount' | 'who' | null; addable: the kinds that may be added
export default function ClaimsStep({ claims, values, addable, onRemove, onSet, speaker = null }) {
  const { t } = useT();
  const money = useMoney();
  const [open, setOpen] = useState(null); // 'add' | the claim whose amount changes
  const kinds = addable.filter((k) => !claims.some((c) => c.kind === k));
  const save = (claim) => { onSet(claim); setOpen(null); };
  return (
    <>
      <p className={styles.plain}>{t(speaker ? 'cases.admin.correct.help' : 'cases.step.understoodHint')}</p>
      {claims.length === 0 ? <p className={styles.notice}>{t(speaker ? 'cases.admin.correct.empty' : 'cases.nothingFound')}</p> : (
        <ul className={styles.claims} data-testid="claims">
          {claims.map((c) => {
            const Icon = CLAIM_ICONS[c.kind];
            const text = claimText(t, money, c, speaker);
            const about = <span className="visually-hidden">: {text}</span>;
            return (
              <li key={c.kind} className={styles.claim}>
                <p className={styles.claimLine}><span className={styles.claimIcon}><Icon size={22} aria-hidden="true" /></span> {text}</p>
                <div className={styles.actions}>
                  {!speaker && <HearIt what={text} build={(tt) => claimText(tt, spokenRupees(tt), c)} />}
                  {values[c.kind] === 'amount' && <Button size="sm" variant="secondary" icon={WalletCards} onClick={() => setOpen(c)}>{t(c.amount ? 'cases.changeAmount' : 'cases.addAmount')}{about}</Button>}
                  <Button size="sm" variant="secondary" icon={X} onClick={() => onRemove(c)}>{t(speaker ? 'cases.admin.correct.notSaid' : 'cases.notSaid')}{about}</Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {kinds.length > 0 && <div className={styles.actions}><Button variant="secondary" icon={Plus} onClick={() => setOpen('add')}>{t('cases.add')}</Button></div>}
      {open === 'add' && <ClaimDialog kinds={kinds} values={values} speaker={speaker} onSave={save} onClose={() => setOpen(null)} />}
      {open && open !== 'add' && <ClaimDialog claim={open} values={values} onSave={save} onClose={() => setOpen(null)} />}
    </>
  );
}
