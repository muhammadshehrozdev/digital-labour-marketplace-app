// "Send my place to my family": the number comes from the worker's own words in the profile ("Brother 0300-1234567"). The place goes from this
// phone into WhatsApp, never to our server.
import { westernDigits } from '../../utils/masks';

// The first Pakistani mobile number in a text, as WhatsApp wants it (923001234567), or null
export function mobileIn(text) {
  const found = /(?:^|\D)(?:(?:\+|00)?92|0)?[\s-]?(3(?:[\s-]?\d){9})(?!\d)/.exec(westernDigits(text));
  return found ? `92${found[1].replace(/\D/g, '')}` : null;
}
export function familyLink(t, { number, area, city, reading }) {
  const place = reading ? t('safety.emergency.familyPlace', { link: `https://www.google.com/maps?q=${reading.lat.toFixed(6)},${reading.lon.toFixed(6)}` }) : null;
  const text = [t('safety.emergency.familyText'), area && city && t('safety.emergency.familyWork', { area, city }), place].filter(Boolean).join('\n');
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}
