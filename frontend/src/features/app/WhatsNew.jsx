// "What's new": the parts of this website and when they were added, as a simple
// module timeline written by hand (src/content/moduleTimeline.js) in the website's language, newest first. Urdu
// is right to left like the rest of the site.
import { useT } from '../../i18n';
import { timelineIn } from '../../content/moduleTimeline';
import { Dialog } from '../../components/ui';
import styles from './AppFeatures.module.css';

// "24 November 2026" (Urdu: "24 نومبر، 2026"): the website's date format with the month in words, Pakistan time.
const DATE_IN_WORDS = { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Karachi' };

export default function WhatsNew({ open, onClose }) {
  const { t, lang, formatDate } = useT();
  const day = (iso) => formatDate(`${iso}T12:00:00+05:00`, DATE_IN_WORDS);
  return (
    <Dialog open={open} onClose={onClose} title={t('appx.whatsNew.title')} description={t('appx.whatsNew.lead')} size="lg">
      <ol className={styles.whatsNew} data-testid="module-timeline">
        {timelineIn(lang).map((m) => (
          <li key={m.module}>
            <h3 className={styles.whatsNewTitle}>{t('appx.whatsNew.module', { n: m.module, title: m.title })}</h3>
            <p className={styles.whatsNewDate}>
              {m.update ? t('appx.whatsNew.updated', { date: day(m.date), what: m.update.label, later: day(m.update.date) }) : day(m.date)}
            </p>
            <ul>{m.points.map((point) => <li key={point}>{point}</li>)}</ul>
          </li>
        ))}
      </ol>
    </Dialog>
  );
}
