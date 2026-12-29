// 🔊 "Hear why" (Module 7): reads the worker's name, the reasons and the good-to-know points in the SPOKEN language
// (Roman Urdu is spoken in Urdu), with the pattern of "Hear this request" (features/booking/HearRequest.jsx).
import { useId, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { skillNameIn } from '../../hooks/useTaxonomy';
import { useT } from '../../i18n';
import { stopSound } from '../assist/audio';
import { useAudioState } from '../assist/useAudioState';
import { useSay } from '../assist/useSay';
import { spokenPoints } from './matchText';
import bookingStyles from '../booking/Booking.module.css';

export default function HearWhy({ match, name }) {
  const { t } = useT();
  const { say } = useSay();
  const { playingId } = useAudioState();
  const id = `why${useId().replace(/:/g, '')}`;
  const [noVoice, setNoVoice] = useState(false);
  const busy = playingId === id;
  const onClick = async () => {
    if (busy) {
      stopSound();
      return;
    }
    const how = await say(id, 'jobs.match.spoken', { name, points: (lang, spokenT) => spokenPoints(spokenT, match, (s) => skillNameIn(s, lang)) });
    setNoVoice(how === 'none');
  };
  return (
    <div className={bookingStyles.hear}>
      <button type="button" className={bookingStyles.hearButton} aria-pressed={busy} onClick={onClick} data-testid="hear-why">
        <Volume2 size={20} aria-hidden="true" /> {t('jobs.match.hear')}<span className="visually-hidden">: {name}</span>
      </button>
      {noVoice && <p className={bookingStyles.muted} role="status">{t('jobs.match.noVoice')}</p>}
    </div>
  );
}
