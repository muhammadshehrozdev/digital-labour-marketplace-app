// /emergency — numbers to call and short first help (Module 10). Public, and part of the app itself: it opens without a login and without internet.
// A worker can send his place to his family with WhatsApp: the place goes from the phone into WhatsApp, never to our server.
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { MapPin, MessageCircle, Phone, ShieldCheck } from 'lucide-react';
import { Alert, Button, PageHeader } from '../../components/ui';
import { useAuth } from '../../context/auth';
import { familyLink, mobileIn } from '../../features/visits/family';
import { readPlace } from '../../features/visits/place';
import { FIRST_HELP, HELP_ICONS } from '../../features/visits/visitText';
import ListenButton from '../../features/wage/ListenButton';
import { useMyProfile } from '../../hooks/useMyProfile';
import { useDocumentTitle, useT } from '../../i18n';
import styles from '../../features/visits/Visits.module.css';

const NUMBERS = [['rescue', '1122'], ['police', '15'], ['gas', '1199']];

function Family() {
  const { t, te } = useT();
  const work = useLocation().state ?? {};
  const { profile, error } = useMyProfile();
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(null); // { link, noPlace }
  if (error || !profile) return null; // the numbers above do not wait for this
  const number = mobileIn(profile.emergencyContact);
  const send = async () => {
    setBusy(true);
    const { reading } = await readPlace();
    const link = familyLink(t, { number, area: work.area, city: work.city, reading });
    setReady({ link, noPlace: !reading });
    setBusy(false);
    window.open(link, '_blank', 'noopener'); // a browser may stop this: the link below stays
  };
  return (
    <section className={styles.section} aria-labelledby="family-title" data-testid="family">
      <h2 id="family-title" className={styles.title}><MapPin size={22} aria-hidden="true" /> {t('safety.emergency.family')}</h2>
      {number ? (
        <>
          <p className={styles.plain}>{t('safety.emergency.familyHint')}</p>
          <div className={styles.actions}>
            <Button size="lg" icon={MessageCircle} loading={busy} onClick={send}>{t('safety.emergency.family')}</Button>
            <ListenButton small build={(st) => st('safety.emergency.familyHint')} />
          </div>
          {ready && (
            <Alert tone="info" title={t('safety.emergency.familyReady')} action={<a className={styles.whatsapp} href={ready.link} target="_blank" rel="noopener noreferrer"><MessageCircle size={20} aria-hidden="true" /> {t('safety.emergency.familyOpen')}</a>}>
              {ready.noPlace ? te('safety.emergency.familyNoPlace') : null}
            </Alert>
          )}
        </>
      ) : (
        <>
          <p className={styles.plain}>{t('safety.emergency.familyNoNumber')}</p>
          <div className={styles.actions}><Button to="/worker/profile/edit?section=about" variant="secondary">{t('safety.emergency.familyAdd')}</Button></div>
        </>
      )}
    </section>
  );
}

export default function Emergency() {
  const { t } = useT();
  const { user } = useAuth();
  useDocumentTitle(t('safety.emergency.title'));
  return (
    <div className={styles.page}>
      <PageHeader title={t('safety.emergency.title')} description={t('safety.emergency.lead')} />
      <ul className={styles.calls} data-testid="emergency-numbers">
        {NUMBERS.map(([id, number]) => (
          <li key={id}>
            <a className={styles.call} href={`tel:${number}`} aria-label={`${number} ${t(`safety.emergency.number.${id}`)}. ${t('safety.emergency.call', { number })}`}>
              <Phone size={32} aria-hidden="true" /> <span className={styles.number} dir="ltr">{number}</span>{' '}
              <span className={styles.callWhat} style={{ gridColumn: '1 / -1' }}>{t(`safety.emergency.number.${id}`)}</span>
            </a>
          </li>
        ))}
      </ul>
      {user?.role === 'worker' && <Family />}
      <section className={styles.page} style={{ paddingBlockEnd: 0 }} aria-labelledby="help-title">
        <h2 id="help-title" className={styles.title}>{t('safety.emergency.helpTitle')}</h2>
        <p className={styles.urgent}>{t('safety.emergency.helpLead')}</p>
        <ul className={styles.cards}>
          {FIRST_HELP.map((id) => {
            const Icon = HELP_ICONS[id];
            return (
              <li key={id} className={styles.section} data-testid="first-help">
                <h3 className={styles.bigLine}><span className={styles.bigIcon}><Icon size={30} aria-hidden="true" /></span> {t(`safety.help.${id}.title`)}</h3>
                <p className={styles.plain}>{t(`safety.help.${id}.text`)}</p>
                <ListenButton build={(st) => `${st(`safety.help.${id}.title`)}. ${st(`safety.help.${id}.text`)}`} />
              </li>
            );
          })}
        </ul>
        <div className={styles.actions}><Button to="/safety" variant="secondary" icon={ShieldCheck}>{t('safety.emergency.toSafety')}</Button></div>
      </section>
    </div>
  );
}
