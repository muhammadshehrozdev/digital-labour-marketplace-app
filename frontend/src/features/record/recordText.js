// Words and links of the work record (Module 8). The server decides everything (which step has a seal, what the check found,
// which buttons fit); these helpers only choose dictionary keys and build the link of a receipt.
import API from '../../api';
import { intlLocale } from '../../i18n/languages';
import { skillNameIn } from '../../hooks/useTaxonomy';
import { dayKey } from '../booking/bookingText';
import { priceLine, readBack, spokenRupees } from '../wage/wageText';

export const PHOTO_STAGES = Object.freeze(['before', 'after']);
export const PHOTO_REASONS = Object.freeze(['person_visible', 'private_place', 'not_this_work', 'other']);
export const LONG_DATE = Object.freeze({ day: 'numeric', month: 'long', year: 'numeric' });
export const DATE_TIME = Object.freeze({ dateStyle: 'medium', timeStyle: 'short' });

// A private photo of a booking: served only to the two people (the login cookie is sent with the request).
export const workPhotoUrl = (bookingId, photoId) => `${API.defaults.baseURL}/bookings/${encodeURIComponent(bookingId)}/photos/${encodeURIComponent(photoId)}/file`;
export const recordPath = (viewer, id) => `${viewer === 'worker' ? '/worker/jobs' : '/bookings'}/${id}/record`;

// The word for a key, or null when a dictionary does not know it (an entry that somebody damaged may hold anything).
const known = (t, key, params) => { const text = t(key, params); return text === key ? null : text; };
const roleWord = (t, role) => (['customer', 'worker'].includes(role) ? t(`wage.terms.by.${role}`) : null);

// ---- what, when, where: the same facts from a booking, a request form, or the content of a sealed step ----
export const factsOfContent = ({ work, when, place } = {}) => ({
  skillId: work?.skillId, skillName: work?.skillName, category: work?.category, preferredDate: when?.day, timeSlot: when?.slot, area: place?.area, city: place?.city, description: work?.description,
});
const isDay = (day) => /^\d{4}-\d{2}-\d{2}$/.test(String(day ?? '')) && !Number.isNaN(Date.parse(day));
const dayIn = (locale, day) => new Intl.DateTimeFormat(locale, { weekday: 'long', ...LONG_DATE }).format(new Date(`${day}T12:00:00Z`));

// "Tomorrow, Tuesday, 22 December 2026": the exact day is always said, because an agreement is read again later.
export function exactDay(t, lang, day, { relative = false } = {}) {
  if (!isDay(day)) return null;
  const words = dayIn(intlLocale(lang), day);
  const near = relative ? dayKey(day) : null;
  return near ? `${t(near)}${t('common.listSeparator')}${words}` : words;
}
export const placeWords = (t, { area, city }) => [area, city].map((x) => String(x ?? '').trim()).filter(Boolean).join(t('common.listSeparator'));

// ---- 🔊 one sentence for everything: the work, the day, the place, the price, the conditions ----
// t and lang belong to the language that is SPOKEN. terms: the price and the conditions in one object.
export function spokenAgreement(t, lang, facts, terms, { intro = 'wage.readBack.you', relative = true } = {}) {
  const sep = t('common.listSeparator');
  const what = [skillNameIn({ skillId: facts.skillId, name: facts.skillName }, lang), exactDay(t, lang, facts.preferredDate, { relative }), facts.timeSlot ? known(t, `booking.slot.${facts.timeSlot}`) : null].filter(Boolean).join(sep);
  const place = placeWords(t, facts);
  return [
    t('record.agreement.spokenWork', { what }),
    place ? t('record.agreement.spokenPlace', { place }) : null,
    terms ? readBack(t, spokenRupees(t), terms, { category: facts.category, prefix: 'wage.spoken.price', intro }) : null,
    terms?.note ? t('wage.readBack.note', { note: terms.note }) : null,
  ].filter(Boolean).join(' ');
}

// ---- the steps ----
export function stepTitle(t, e) {
  const c = e.content ?? {};
  const general = known(t, `record.check.kind.${e.kind}`) ?? t('record.steps.number', { n: e.n ?? '' });
  const by = roleWord(t, c.step?.by ?? c.photo?.by);
  if (e.kind === 'offer') return by ? t('record.steps.offer', { by }) : general;
  if (e.kind === 'agreement') return c.consent?.version ? t('record.steps.agreement', { version: c.consent.version }) : general;
  if (e.kind === 'photo_added') return (by && known(t, `record.steps.photo_${c.photo.stage}`, { by })) || t('record.steps.photo_added');
  if (e.kind === 'payment') return known(t, `record.steps.payment_${c.payment?.answer}`) ?? t('record.steps.payment');
  if (e.kind === 'work_done') return known(t, `record.steps.work_done_${c.step?.by}`) ?? t('record.steps.work_done');
  return known(t, `record.steps.${e.kind}`) ?? general;
}

// The second line of a step: its price, its payment, how the booking ended. null = nothing to add.
export function stepDetail(t, money, e) {
  const { price, payment, result } = e.content ?? {};
  if (['offer', 'agreement'].includes(e.kind)) return priceLine(t, money, price) || null;
  if (e.kind === 'payment' && Number.isFinite(payment?.amount)) return [money(payment.amount), known(t, `wage.kind.${payment.kind}`)].filter(Boolean).join(' · ');
  if (e.kind === 'dispute_decided') return known(t, `booking.dispute.decision.${result?.decision}`);
  if (e.kind === 'closed') return known(t, `booking.outcome.${result?.outcome}`);
  return null;
}

// ---- what the check found, in plain words: "the price, a photo" ----
const PLACES_SHOWN = 5;
export function problemWord(t, { code, n, key, part }) {
  if (code === 'step_not_recorded' || code === 'not_sealed') return known(t, `record.check.kind.${String(key).split(':')[0]}`) ?? t('record.parts.record');
  let word = (part && known(t, `record.parts.${part}`)) || t('record.parts.record');
  if (code === 'booking_missing') word = t('record.parts.booking');
  else if (/^photo_/.test(code)) word = t('record.parts.photo');
  return Number.isInteger(n) ? t('record.parts.inStep', { part: word, n }) : word;
}
export function problemWords(t, problems = []) {
  const words = [...new Set(problems.map((p) => problemWord(t, p)))];
  return [...words.slice(0, PLACES_SHOWN), ...(words.length > PLACES_SHOWN ? ['…'] : [])].join(t('common.listSeparator'));
}

// ---- the receipt: it stands after "#", so a browser never sends it to a server when the link is opened ----
export const receiptLink = (origin, receipt) => `${origin}/check#r=${receipt}`;
export const whatsappLink = (message) => `https://wa.me/?text=${encodeURIComponent(message)}`;

// The receipt in a link, in a whole message, or typed alone. '' = there is none (for example a link that was cut off).
export function receiptFrom(input) {
  let text = String(input ?? '').trim();
  try { text = decodeURIComponent(text); } catch { /* not encoded: use it as it is */ }
  const found = /#r=(\S+)/.exec(text)?.[1] ?? /BK-\d{4}-\d+\.\d+\.\S+/.exec(text)?.[0] ?? (/[\s/#]/.test(text) ? '' : text);
  return found.replace(/[.,;:)"'»۔]+$/u, '');
}
