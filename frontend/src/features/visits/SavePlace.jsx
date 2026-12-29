// "Save the place of work" (optional): first the question whether the person is there, then the browser asks. The worker never sees it, and it
// is deleted when the job is finished.
import { useState } from 'react';
import { MapPinHouse, Trash2 } from 'lucide-react';
import API from '../../api';
import { Alert, Button } from '../../components/ui';
import { useT } from '../../i18n';
import { apiError } from '../../utils/apiErrors';
import ListenButton from '../wage/ListenButton';
import { readPlace } from './place';
import styles from './Visits.module.css';

export default function SavePlace({ booking: b, onChanged }) {
  const { t, te } = useT();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null); // { tone, text }
  const saved = b.visit.placeSaved;
  const run = async (work) => {
    setBusy(true);
    setNote(null);
    try {
      await work();
    } catch (err) {
      setNote({ tone: 'warning', error: apiError(err) });
    } finally {
      setBusy(false);
    }
  };
  const save = () => run(async () => {
    const { reading, problem } = await readPlace();
    if (problem) { setNote({ tone: 'info', error: `visits.customer.place.${problem}` }); return; }
    const { data } = await API.post(`/bookings/${b._id}/work-place`, { reading });
    setAsking(false);
    onChanged(data.booking);
  });
  const remove = () => run(async () => {
    const { data } = await API.delete(`/bookings/${b._id}/work-place`);
    onChanged(data.booking);
    setNote({ tone: 'success', error: 'visits.customer.place.deleted' });
  });
  return (
    <div className={styles.placeBox} data-testid="save-place">
      {saved ? (
        <>
          <p className={styles.strong}><MapPinHouse size={18} aria-hidden="true" /> {t('visits.customer.place.saved')}</p>
          <div className={styles.actions}><Button variant="secondary" icon={Trash2} loading={busy} onClick={remove}>{t('visits.customer.place.delete')}</Button></div>
        </>
      ) : asking ? (
        <>
          <p className={styles.strong}>{t('visits.customer.place.question')}</p>
          <div className={styles.pair}>
            <Button size="lg" loading={busy} onClick={save}>{t('visits.customer.place.yes')}</Button>
            <Button size="lg" variant="secondary" disabled={busy} onClick={() => { setAsking(false); setNote(null); }}>{t('visits.customer.place.notNow')}</Button>
          </div>
        </>
      ) : (
        <div className={styles.actions}><Button variant="secondary" icon={MapPinHouse} onClick={() => setAsking(true)}>{t('visits.customer.place.save')}</Button><span className={styles.muted}>{t('visits.customer.place.optional')}</span></div>
      )}
      <p className={styles.muted}>{t('visits.customer.place.hint')}</p>
      <ListenButton small build={(st) => [asking && !saved && st('visits.customer.place.question'), st('visits.customer.place.hint')].filter(Boolean).join(' ')} />
      {note && <Alert tone={note.tone}>{te(note.error)}</Alert>}
    </div>
  );
}
