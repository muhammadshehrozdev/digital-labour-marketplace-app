// What two people agree on, with pictures (Module 8): the work, the customer's own words about it, the day and the time, the place. Shown above the price in the
// windows "Agree to this price?" and "Is this right?", on the request page next to an offer, and on the work record page.
// relative: also say "Today" or "Tomorrow" (never on a record, which is read again later).
import { MapPin, MessageSquareText } from 'lucide-react';
import { TradeArt } from '../../components/illustrations';
import { useTaxonomy } from '../../hooks/useTaxonomy';
import { useT } from '../../i18n';
import { DAY_ICON, SLOT_ICONS } from '../booking/bookingText';
import { exactDay, placeWords } from './recordText';
import styles from './Record.module.css';

export default function AgreementLines({ facts, relative = true }) {
  const { t, lang } = useT();
  const { skillName } = useTaxonomy();
  const SlotIcon = SLOT_ICONS[facts.timeSlot] ?? null;
  const day = exactDay(t, lang, facts.preferredDate, { relative });
  const place = placeWords(t, facts);
  return (
    <ul className={styles.lines} data-testid="agreement-lines">
      <li><TradeArt category={facts.category} size={32} /> <strong>{skillName({ skillId: facts.skillId, name: facts.skillName })}</strong></li>
      {facts.description && <li><MessageSquareText size={20} aria-hidden="true" /> <span dir="auto">{facts.description}</span></li>}
      {day && <li><DAY_ICON size={20} aria-hidden="true" /> <span>{day}</span></li>}
      {SlotIcon && <li><SlotIcon size={20} aria-hidden="true" /> <span>{t(`booking.slot.${facts.timeSlot}`)}</span></li>}
      {place && <li><MapPin size={20} aria-hidden="true" /> <span dir="auto">{place}</span></li>}
    </ul>
  );
}
