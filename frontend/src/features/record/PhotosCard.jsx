// The photos of the work on a booking (Module 8): before and after, who added each photo and when, add, open large, delete,
// report. The server decides every button (photoActions, canDelete, canReport); a photo is never a must. The privacy words are
// in the window of every upload; the tick is asked for this person's first photo of the booking.
import { useRef, useState } from 'react';
import { Camera, EyeOff, Flag, ImageOff, Save, Trash2, X } from 'lucide-react';
import API from '../../api';
import { Alert, Button, Checkbox, ConfirmDialog, Dialog, FileUpload, ProgressBar, RadioCardGroup, useToast } from '../../components/ui';
import { useT } from '../../i18n';
import { apiError } from '../../utils/apiErrors';
import FieldAssist from '../assist/FieldAssist';
import AskFirstPhoto from './AskFirstPhoto';
import { DATE_TIME, PHOTO_REASONS, PHOTO_STAGES, workPhotoUrl } from './recordText';
import styles from './Record.module.css';

// One photo, or the line that a removed one leaves. children: the buttons.
export function PhotoItem({ photo: p, bookingId, name, viewer, onOpen, children }) {
  const { t, formatDate } = useT();
  if (p.status !== 'kept') {
    const date = formatDate(p.removedAt);
    return (
      <li className={styles.photo}>
        <p className={styles.gone}><ImageOff size={18} aria-hidden="true" /> {t(p.status === 'expired' ? 'record.photos.expired' : 'record.photos.removed', { date })}</p>
        {p.status === 'removed' && p.removedBy && <p className={styles.muted}>{t(`record.photos.removedBy.${p.removedBy}`)}{p.removedBy === 'admin' && PHOTO_REASONS.includes(p.removeReason) && ` ${t(`record.photos.reason.${p.removeReason}`)}.`}</p>}
      </li>
    );
  }
  const date = formatDate(p.at, DATE_TIME);
  return (
    <li className={styles.photo}>
      {!p.canSee && <p className={styles.gone}><EyeOff size={18} aria-hidden="true" /> {t('record.photos.adminHidden')}</p>}
      {p.canSee && viewer === 'admin' && <AskFirstPhoto bookingId={bookingId} photo={p} name={name} />}
      {p.canSee && viewer !== 'admin' && (
        <button type="button" className={`${styles.photoButton} ${styles.noPrint}`} aria-label={t('record.photos.openLarge', { name })} onClick={() => onOpen(p, name)}>
          <img src={workPhotoUrl(bookingId, p._id)} alt={name} className={styles.thumb} loading="lazy" />
        </button>
      )}
      <p className={styles.muted}>{p.by === viewer ? t('record.photos.byYou', { date }) : t('record.photos.byLine', { by: t(`wage.terms.by.${p.by}`), date })}</p>
      {p.report?.status === 'waiting' && <p className={styles.gone}><Flag size={18} aria-hidden="true" /> {t('record.photos.reported')}</p>}
      {p.report?.status === 'kept' && <p className={styles.muted}>{t('record.photos.reportKept')}</p>}
      {children}
    </li>
  );
}

// Both stages with their photos, and the window with the large picture. actions(photo, name) and foot(stage) are optional.
export function PhotoStages({ photos, bookingId, viewer, actions, foot, headingLevel: H = 'h3' }) {
  const { t } = useT();
  const [large, setLarge] = useState(null); // { photo, name }
  return (
    <>
      <div className={styles.stages}>
        {PHOTO_STAGES.map((stage) => {
          const list = photos.filter((p) => p.stage === stage);
          return (
            <section key={stage} className={styles.stage} aria-labelledby={`photos-${stage}`}>
              <H id={`photos-${stage}`} className={styles.stageTitle}>{t(`record.photos.${stage}`)}</H>
              {list.length === 0 ? <p className={styles.muted}>{t('record.photos.none')}</p> : (
                <ul className={styles.photoList}>
                  {list.map((p, i) => {
                    const name = t('record.photos.alt', { stage: t(`record.photos.${stage}`), n: i + 1, by: t(`wage.terms.by.${p.by}`) });
                    return <PhotoItem key={p._id} photo={p} bookingId={bookingId} name={name} viewer={viewer} onOpen={(photo) => setLarge({ photo, name })}>{actions?.(p, name)}</PhotoItem>;
                  })}
                </ul>
              )}
              {foot?.(stage)}
            </section>
          );
        })}
      </div>
      <Dialog open={Boolean(large)} onClose={() => setLarge(null)} title={large ? t(`record.photos.${large.photo.stage}`) : ''} size="lg">
        {large && <img src={workPhotoUrl(bookingId, large.photo._id)} alt={large.name} className={styles.large} />}
      </Dialog>
    </>
  );
}

function AddPhotoForm({ bookingId, stage, askConsent, onAdded, onClose }) {
  const { t, te } = useT();
  const [file, setFile] = useState(null);
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [progress, setProgress] = useState(null);
  const controller = useRef(null); // to cancel a running upload
  const submit = async (e) => {
    e.preventDefault();
    const found = { ...(file ? {} : { file: { key: 'record.photos.needPhoto' } }), ...(askConsent && !consent ? { consent: 'record.photos.needConsent' } : {}) };
    setErrors(found);
    setError(null);
    if (Object.keys(found).length) return;
    const form = new FormData();
    form.append('stage', stage);
    form.append('consent', 'true');
    form.append('image', file);
    setProgress(0);
    controller.current = new AbortController();
    try {
      const { data } = await API.post(`/bookings/${bookingId}/photos`, form, {
        timeout: 120000, signal: controller.current.signal, onUploadProgress: (ev) => ev.total && setProgress(Math.round((ev.loaded / ev.total) * 100)),
      });
      onAdded(data.booking);
    } catch (err) {
      setError(err?.code === 'ERR_CANCELED' ? { key: 'workerx.upload.cancelled' } : apiError(err));
      setProgress(null);
    } finally {
      controller.current = null;
    }
  };
  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <p className={styles.privacy}><EyeOff size={20} aria-hidden="true" /> <span>{t('record.photos.privacy')}</span></p>
      <FileUpload label={t('record.photos.photo')} required editable value={file} onChange={setFile} error={errors.file} assist="record.photo" />
      {askConsent && (
        <div>
          <Checkbox label={t('record.photos.consent')} checked={consent} onChange={setConsent} aria-invalid={errors.consent ? true : undefined} />
          <FieldAssist helpKey="record.consent" label={t('record.photos.consent')} />
          {errors.consent && <p className={styles.error} role="alert">{t(errors.consent)}</p>}
        </div>
      )}
      {error && <Alert tone="danger">{te(error)}</Alert>}
      {progress !== null && (
        <div className={styles.form}>
          <ProgressBar value={progress} label={t('evidence.form.uploading')} />
          <Button size="sm" variant="secondary" icon={X} onClick={() => controller.current?.abort()}>{t('workerx.upload.cancel')}</Button>
        </div>
      )}
      <div className={styles.actions}>
        <Button type="submit" size="lg" icon={Save} loading={progress !== null}>{t('record.photos.save')}</Button>
        <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
      </div>
    </form>
  );
}

function ReportDialog({ photo, bookingId, onDone, onClose }) {
  const { t, te } = useT();
  const [reason, setReason] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!reason) { setError({ code: 'WORK_PHOTO_REASON_INVALID' }); return; }
    setBusy(true);
    setError(null);
    try {
      const { data } = await API.post(`/bookings/${bookingId}/photos/${photo._id}/report`, { reason });
      onDone(data.booking);
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('record.photos.report')}
      footer={<><Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button><Button icon={Flag} loading={busy} onClick={send}>{t('record.photos.reportSend')}</Button></>}
    >
      <div className={styles.form}>
        <p className={styles.plain}>{t('record.photos.reportIntro')}</p>
        <RadioCardGroup legend={t('record.photos.reportWhy')} name="photo-reason" value={reason} onChange={setReason} assist="record.photoReason" listen="photoReason" options={PHOTO_REASONS.map((r) => ({ value: r, title: t(`record.photos.reason.${r}`) }))} />
        {error && <p className={styles.error} role="alert">{te(error)}</p>}
      </div>
    </Dialog>
  );
}

export default function PhotosCard({ booking: b, viewer, onChanged }) {
  const { t, te } = useT();
  const toast = useToast();
  const [adding, setAdding] = useState(null); // 'before' | 'after'
  const [deleting, setDeleting] = useState(null);
  const [reporting, setReporting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const photos = b.workPhotos ?? [];
  const may = b.photoActions ?? {};
  if (!photos.length && !PHOTO_STAGES.some((s) => may[s]?.add)) return null;
  const done = (key, fresh) => {
    setAdding(null);
    setReporting(null);
    setError(null);
    toast.show({ tone: 'success', title: t(key) });
    onChanged?.(fresh);
  };
  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await API.delete(`/bookings/${b._id}/photos/${deleting._id}`);
      done('record.photos.deleted', data.booking);
    } catch (err) {
      setError(apiError(err));
    } finally {
      setDeleting(null);
      setBusy(false);
    }
  };
  // an own photo that can still be deleted needs no report; later the owner may report it too ("something private can be seen")
  const mayReport = (p) => p.canReport && !(p.by === viewer && p.canDelete);
  const actions = (p, name) => (p.canDelete || mayReport(p)) && (
    <div className={styles.actions}>
      {p.canDelete && <Button size="sm" variant="secondary" icon={Trash2} aria-label={`${t('record.photos.delete')}: ${name}`} onClick={() => setDeleting(p)}>{t('record.photos.delete')}</Button>}
      {mayReport(p) && <Button size="sm" variant="ghost" icon={Flag} aria-label={`${t('record.photos.report')}: ${name}`} onClick={() => setReporting(p)}>{t('record.photos.report')}</Button>}
    </div>
  );
  const foot = (stage) => may[stage]?.add && (
    <>
      <Button size="lg" variant="secondary" icon={Camera} aria-label={t('record.photos.addTo', { stage: t(`record.photos.${stage}`) })} onClick={() => setAdding(stage)}>{t('record.photos.add')}</Button>
      <p className={styles.muted}>{t('record.photos.left', { count: may[stage].left })}</p>
    </>
  );
  return (
    <section className={styles.section} aria-labelledby={`photos-title-${b._id}`} data-testid="photos-card" id="photos">
      <h2 id={`photos-title-${b._id}`} className={styles.sectionTitle}><Camera size={20} aria-hidden="true" /> {t('record.photos.title')}</h2>
      <p className={styles.muted}>{t('record.photos.optional')}</p>
      <PhotoStages photos={photos} bookingId={b._id} viewer={viewer} actions={actions} foot={foot} />
      {error && <Alert tone="danger">{te(error)}</Alert>}
      {b.record?.photoKeepDays && <p className={styles.muted}>{t('record.photos.keepTime', { days: b.record.photoKeepDays })}</p>}
      <Dialog open={Boolean(adding)} onClose={() => setAdding(null)} title={adding ? t(`record.photos.${adding}`) : ''}>
        {adding && <AddPhotoForm bookingId={b._id} stage={adding} askConsent={!photos.some((p) => p.by === viewer)} onAdded={(fresh) => done('record.photos.saved', fresh)} onClose={() => setAdding(null)} />}
      </Dialog>
      {reporting && <ReportDialog photo={reporting} bookingId={b._id} onDone={(fresh) => done('record.photos.reportSent', fresh)} onClose={() => setReporting(null)} />}
      <ConfirmDialog
        open={Boolean(deleting)}
        title={t('record.photos.delete')}
        message={t('record.photos.deleteText')}
        confirmLabel={t('record.photos.delete')}
        tone="danger"
        loading={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={remove}
      />
    </section>
  );
}
