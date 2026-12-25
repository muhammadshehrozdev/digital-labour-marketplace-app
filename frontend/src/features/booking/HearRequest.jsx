// 🔊 "Hear this request": reads a composed sentence in the SPOKEN language
// ("New work: house wiring, tomorrow, morning, G-9 Markaz, Islamabad"), then, when that ends, the
// customer's own words in their own script with the read-back ("Written: ...").
// Module 5: when the request comes with a price offer, the sentence ends with it ("The customer offers
// two thousand five hundred rupees for the whole job."); amounts are said as numbers, so the voice says them in words.
// Module 6: a request sent from a job request also says the kind of work ("Kind of work: repair.").
// Never a budget: the booking has none.
import { useEffect, useId, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { skillNameIn } from '../../hooks/useTaxonomy';
import { useT } from '../../i18n';
import { getAudioState, stopSound, subscribeAudio } from '../assist/audio';
import { useAudioState } from '../assist/useAudioState';
import { useSay } from '../assist/useSay';
import { dayKey } from './bookingText';
import { priceLine, spokenRupees } from '../wage/wageText';
import styles from './Booking.module.css';

export default function HearRequest({ booking: b }) {
  const { t, formatDate } = useT();
  const { say, readBack } = useSay();
  const { playingId } = useAudioState();
  const id = `hear${useId().replace(/:/g, '')}`;
  const [noVoice, setNoVoice] = useState(false);
  const cleanup = useRef(null);
  useEffect(() => () => cleanup.current?.(), []);
  const busy = playingId === id;

  const onClick = async () => {
    if (busy) {
      cleanup.current?.();
      stopSound();
      return;
    }
    cleanup.current?.();
    const day = dayKey(b.preferredDate);
    const params = {
      skill: (lang) => skillNameIn({ skillId: b.skillId, name: b.skillName }, lang),
      day: (lang, spokenT) => (day ? spokenT(day) : formatDate(`${b.preferredDate}T12:00:00Z`, { weekday: 'long', day: 'numeric', month: 'long' })),
      slot: (lang, spokenT) => spokenT(`booking.slot.${b.timeSlot}`),
      area: b.area,
      city: b.city,
    };
    const offer = b.terms?.offer ?? (b.terms?.status === 'proposed' ? b.terms.current : null);
    const kind = b.job?.taskType ?? null;
    const how = offer || kind
      ? await say(id, 'help.wage.say', {
        say: (lang, spokenT) => {
          const values = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, typeof v === 'function' ? v(lang, spokenT) : v]));
          return [
            spokenT('booking.hear.sentence', values),
            kind ? spokenT('jobs.spoken.kind', { kind: spokenT(`jobs.task.${kind}`) }) : null,
            offer ? spokenT('wage.spoken.offer', { price: priceLine(spokenT, spokenRupees(spokenT), offer, 'wage.spoken.price') }) : null,
          ].filter(Boolean).join(' ');
        },
      })
      : await say(id, 'booking.hear.sentence', params);
    if (how === 'none') {
      setNoVoice(true);
      return;
    }
    if (!b.description) return;
    // when the sentence has ended by itself (not stopped, not replaced by another sound), read the text
    let started = getAudioState().playingId === id; // say() returns once the sentence has started
    const unsubscribe = subscribeAudio(() => {
      const state = getAudioState(); // listeners are called without arguments
      if (state.playingId === id) started = true;
      else if (started || state.playingId !== null) {
        unsubscribe();
        cleanup.current = null;
        if (state.playingId === null) readBack(id, b.description);
      }
    });
    cleanup.current = () => { unsubscribe(); cleanup.current = null; };
  };

  return (
    <div className={styles.hear}>
      <button type="button" className={styles.hearButton} aria-pressed={busy} onClick={onClick} data-testid="hear-request">
        <Volume2 size={22} aria-hidden="true" /> {t('booking.hear.button')}
      </button>
      {noVoice && <p className={styles.muted}>{t('booking.hear.noVoice')}</p>}
    </div>
  );
}
