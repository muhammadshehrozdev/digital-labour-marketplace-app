// A private photo for an admin (Module 8): every look is written to the audit log, so nothing is loaded before the admin
// presses "Show the photo".
import { useState } from 'react';
import { Eye } from 'lucide-react';
import { Button } from '../../components/ui';
import { useT } from '../../i18n';
import { workPhotoUrl } from './recordText';
import styles from './Record.module.css';

export default function AskFirstPhoto({ bookingId, photo, name }) {
  const { t } = useT();
  const [shown, setShown] = useState(false);
  if (shown) return <img src={workPhotoUrl(bookingId, photo._id)} alt={name} className={styles.large} />;
  return <div><Button size="sm" variant="secondary" icon={Eye} aria-label={`${t('record.admin.show')}: ${name}`} onClick={() => setShown(true)}>{t('record.admin.show')}</Button></div>;
}
