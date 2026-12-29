// "Your own voice" (Module 9): record, listen, send, play, delete. Only for the speaker. If this browser cannot record, nothing is shown.
// Pressing "Send this recording" right under "Only you and the admin can hear this" is the consent; nothing is sent before that.
import { useId, useRef, useState } from 'react';
import { Lock, Mic, Play, RotateCcw, Send, Square, Trash2 } from 'lucide-react';
import API from '../../api';
import { Alert, Button, ConfirmDialog, useToast } from '../../components/ui';
import { useT } from '../../i18n';
import { apiError } from '../../utils/apiErrors';
import { play, stopSound } from '../assist/audio';
import { useAudioState } from '../assist/useAudioState';
import { recordingType, recordingUrl, useRecorder } from './recorder';
import { useCaseOptions } from './useCaseOptions';
import styles from './Cases.module.css';

const LIMITS = { seconds: 60, bitsPerSecond: 24000, keepDays: 180 };

export function PlayButton({ url, children }) {
  const { t } = useT();
  const id = `voice${useId()}`;
  const { playingId } = useAudioState();
  const [silent, setSilent] = useState(false);
  const playing = playingId === id;
  const onClick = async () => {
    if (playing) { stopSound(); return; }
    setSilent((await play({ id, clip: url })) === 'none');
  };
  return (
    <>
      <Button variant="secondary" icon={playing ? Square : Play} aria-pressed={playing} onClick={onClick}>{children}</Button>
      {silent && <p className={styles.error} role="alert">{t('cases.voice.noSound')}</p>}
    </>
  );
}

// before: what must be sent first (an answer without words); it is sent only once, also when the recording has to be sent again
function Recorder({ caseId, target, limits, onChanged, before = null }) {
  const { t, te } = useT();
  const toast = useToast();
  const rec = useRecorder({ maxSeconds: limits.seconds, bitsPerSecond: limits.bitsPerSecond });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const begun = useRef(false);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      if (before && !begun.current) { await before(); begun.current = true; }
      const form = new FormData();
      form.append('for', target);
      form.append('seconds', String(rec.result.seconds));
      form.append('consent', 'true');
      form.append('recording', rec.result.blob, rec.result.blob.type.includes('mp4') ? 'recording.m4a' : 'recording.webm');
      const { data } = await API.post(`/cases/${caseId}/recordings`, form);
      toast.show({ tone: 'success', title: t('cases.voice.sent') });
      onChanged(data.case);
    } catch (err) {
      setError(apiError(err));
      setBusy(false);
    }
  };
  return (
    <div className={styles.voice} role="group" aria-label={t('cases.voice.title')}>
      <p className={styles.strong}>{t('cases.voice.title')}</p>
      <p className={styles.muted}>{t(before ? 'cases.voice.insteadHelp' : 'cases.voice.optional')}</p>
      <p className={styles.notice}><Lock size={18} aria-hidden="true" /> {t('cases.voice.who')}</p>
      <p className={styles.muted}>{t('cases.voice.notRead')}</p>
      <p className={styles.muted}>{t('cases.voice.keep', { days: limits.keepDays })}</p>
      {(rec.state === 'idle' || rec.state === 'asking') && <div className={styles.actions}><Button icon={Mic} size="lg" loading={rec.state === 'asking'} onClick={rec.start}>{t('cases.voice.start')}</Button></div>}
      {rec.state === 'recording' && (
        <>
          <p className={styles.running}><span className={styles.dot} aria-hidden="true" /> {t('cases.voice.running', { seconds: rec.seconds, max: limits.seconds })}</p>
          <div className={styles.actions}><Button icon={Square} size="lg" variant="danger" onClick={rec.stop}>{t('cases.voice.stop')}</Button></div>
        </>
      )}
      {rec.state === 'done' && (
        <div className={styles.actions}>
          <PlayButton url={rec.result.url}>{t('cases.voice.listen')}</PlayButton>
          <Button variant="secondary" icon={RotateCcw} disabled={busy} onClick={rec.start}>{t('cases.voice.again')}</Button>
          <Button icon={Send} loading={busy} onClick={send}>{t('cases.voice.send')}</Button>
        </div>
      )}
      {rec.failed && <Alert tone="warning">{t('cases.voice.failed')}</Alert>}
      {error && <Alert tone="danger">{te(error)}</Alert>}
    </div>
  );
}

// "Answer with my voice instead": for a person who does not write. Nothing is sent before he presses "Send this recording".
export function VoiceInstead({ c, target, before, onChanged }) {
  const { t } = useT();
  const limits = useCaseOptions()?.recording ?? LIMITS;
  const [open, setOpen] = useState(false);
  if (!recordingType()) return null;
  if (!open) return <div className={styles.actions}><Button variant="secondary" size="lg" icon={Mic} onClick={() => setOpen(true)}>{t('cases.voice.instead')}</Button></div>;
  return <Recorder caseId={c._id} target={String(target)} limits={limits} onChanged={onChanged} before={before} />;
}

// target: 'statement' or a question's id; recording: the one that was sent, or null
export default function VoiceBox({ c, target, recording, onChanged }) {
  const { t, te } = useT();
  const toast = useToast();
  const limits = useCaseOptions()?.recording ?? LIMITS;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await API.delete(`/cases/${c._id}/recordings/${recording._id}`);
      toast.show({ tone: 'success', title: t('cases.voice.deleted') });
      onChanged(data.case);
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };
  if (!recording) {
    return c.actions.record.includes(String(target)) && recordingType() ? <Recorder caseId={c._id} target={String(target)} limits={limits} onChanged={onChanged} /> : null;
  }
  if (recording.status !== 'kept') return <p className={styles.muted}>{t('cases.voice.deleted')}</p>;
  return (
    <div className={styles.voice}>
      <p className={styles.strong}>{t('cases.voice.yours', { seconds: recording.seconds })}</p>
      <div className={styles.actions}>
        <PlayButton url={recordingUrl(c._id, recording._id)}>{t('cases.voice.listen')}</PlayButton>
        {c.actions.deleteRecording && <Button variant="ghost" icon={Trash2} onClick={() => setAsking(true)}>{t('cases.voice.delete')}</Button>}
      </div>
      {error && <Alert tone="danger">{te(error)}</Alert>}
      <ConfirmDialog open={asking} title={t('cases.voice.delete')} message={t('cases.voice.deleteAsk')} confirmLabel={t('cases.voice.delete')} tone="danger" loading={busy} onConfirm={remove} onCancel={() => setAsking(false)} />
    </div>
  );
}
