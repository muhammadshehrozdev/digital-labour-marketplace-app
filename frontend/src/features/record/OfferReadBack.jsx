// A request that is sent with a price (Module 8): before "Send the request", the work, the day, the place and the price once more,
// one 🔊 for everything, and the sentence that sending means yes. Nothing is shown while no price is written.
import { useT } from '../../i18n';
import ListenButton from '../wage/ListenButton';
import { readBack, rupees } from '../wage/wageText';
import AgreementLines from './AgreementLines';
import { spokenAgreement } from './recordText';
import styles from './Record.module.css';

export default function OfferReadBack({ facts, offer }) {
  const { t, formatNumber } = useT();
  if (!offer) return null;
  return (
    <div className={styles.card} data-testid="offer-read-back">
      <AgreementLines facts={facts} />
      <p className={styles.plain}>{readBack(t, (n) => rupees(t, formatNumber, n), offer, { category: facts.category })}</p>
      <ListenButton label={t('record.agreement.hearAll')} build={(spokenT, lang) => spokenAgreement(spokenT, lang, facts, offer)} />
      <p className={styles.muted}>{t('record.agreement.sendMeansYes')}</p>
    </div>
  );
}
