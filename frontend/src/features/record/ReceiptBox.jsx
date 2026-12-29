// "Your receipt" (Module 8): the link that a person keeps outside this website. The message holds only the booking number and
// the link: no name and no price. The receipt stands after "#", so opening the link never sends it to a server log. For paper,
// where a link cannot be pressed: the booking number, the step number and the short code.
import { useState } from 'react';
import { Copy, MessageCircle, Printer, ReceiptText, Share2 } from 'lucide-react';
import { Button, useToast } from '../../components/ui';
import { useT } from '../../i18n';
import { receiptLink, whatsappLink } from './recordText';
import styles from './Record.module.css';

export default function ReceiptBox({ code, receipt, state }) {
  const { t } = useT();
  const toast = useToast();
  const [showLink, setShowLink] = useState(false);
  const { origin } = window.location;
  const title = <h2 id="receipt-title" className={styles.sectionTitle}><ReceiptText size={20} aria-hidden="true" /> {t('record.receipt.title')}</h2>;
  if (!receipt) {
    return (
      <section className={styles.section} aria-labelledby="receipt-title">
        {title}
        <p className={styles.plain}>{t(state === 'changed' ? 'record.receipt.noneChanged' : 'record.receipt.none')}</p>
      </section>
    );
  }
  const link = receiptLink(origin, receipt.text);
  const message = t('record.receipt.message', { code, link });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.show({ tone: 'success', title: t('record.receipt.copied') });
    } catch {
      setShowLink(true);
    }
  };
  const share = async () => {
    try {
      await navigator.share({ title: t('record.receipt.title'), text: message });
    } catch (err) {
      if (err?.name !== 'AbortError') setShowLink(true); // a closed share window is not a problem
    }
  };
  return (
    <section className={styles.section} aria-labelledby="receipt-title">
      {title}
      <p className={styles.plain}>{t('record.receipt.why')}</p>
      <div className={`${styles.actions} ${styles.noPrint}`}>
        <a className={styles.whatsapp} href={whatsappLink(message)} target="_blank" rel="noopener noreferrer"><MessageCircle size={20} aria-hidden="true" /> {t('record.receipt.whatsapp')}</a>
        {typeof navigator.share === 'function' && <Button variant="secondary" icon={Share2} onClick={share}>{t('record.receipt.share')}</Button>}
        <Button variant="secondary" icon={Copy} onClick={copy}>{t('record.receipt.copy')}</Button>
        <Button variant="secondary" icon={Printer} onClick={() => window.print()}>{t('record.receipt.print')}</Button>
      </div>
      {showLink && (
        <div className={`${styles.form} ${styles.noPrint}`}>
          <p className={styles.plain} role="status">{t('record.receipt.copyFailed')}</p>
          <p className={styles.linkText} dir="ltr" data-testid="receipt-link">{link}</p>
        </div>
      )}
      <p className={`${styles.muted} ${styles.noPrint}`}>{t('record.receipt.private')}</p>
      <div className={styles.form} data-testid="receipt-paper">
        <p className={styles.muted}>{t('record.receipt.paper')}</p>
        <dl className={styles.facts}>
          <div className={styles.fact}><dt>{t('wage.record.code')}</dt><dd><span dir="ltr" className="tabular">{code}</span></dd></div>
          <div className={styles.fact}><dt>{t('record.receipt.step')}</dt><dd className="tabular">{receipt.n}</dd></div>
          {receipt.code && <div className={styles.fact}><dt>{t('record.receipt.code')}</dt><dd><span dir="ltr" className="tabular">{receipt.code}</span></dd></div>}
        </dl>
        <p className={styles.muted}>{t('record.receipt.where', { address: `${origin}/check` })}</p>
      </div>
    </section>
  );
}
