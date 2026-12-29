// Module 7: the reason codes of "Best match" as sentences and pictures. The server decides which points are
// true and sends codes with public facts (backend/services/matching/reasons.js); nothing is computed here.
import {
  BadgeCheck, CalendarClock, CalendarDays, ChevronDown, ChevronUp, ChevronsUp, CircleCheck, CircleHelp, Hammer, Handshake, MapPin, MapPinned, Minus, MoonStar, ShieldAlert,
  ShieldCheck, ThumbsUp, Timer, Wrench,
} from 'lucide-react';

const ICONS = Object.freeze({
  skill_all: Wrench, skill_some: Wrench, trade_only: Hammer, same_city: MapPin, nearby_city: MapPinned, evidence: BadgeCheck, history_skill: CircleCheck, history_any: CircleCheck,
  experience: CalendarDays, reputation: ThumbsUp, reliability: Handshake, available: CircleCheck, identity: ShieldCheck,
  offline: MoonStar, busy: Timer, day_maybe_busy: CalendarClock, missing_skills: CircleHelp, disputed_proof: ShieldAlert,
});
export const pointIcon = (code) => ICONS[code] ?? CircleHelp;
export const EFFECT_ICONS = Object.freeze({ raises_a_lot: ChevronsUp, raises: ChevronUp, little: Minus, lowers: ChevronDown });

// { code, params } -> a sentence. skillName: (skill) => the name in the language of `t` (screen or voice).
export function pointText(t, { code, params = {} }, skillName) {
  const skills = (params.skills ?? []).map(skillName).join(t('common.listSeparator'));
  // plural forms count the jobs, the reviews, the years, or the accepted jobs
  const count = params.count ?? params.years ?? params.accepted;
  return t(code === 'same_city' ? 'jobs.workers.sameCity' : `jobs.match.${code}`, { ...params, skills, count });
}

// What "Hear why" says after the name: the reasons, then the good-to-know points, each as its own sentence.
export function spokenPoints(t, match, skillName) {
  const stop = t('jobs.match.spoken', { name: '', points: '' }).trim(); // "." or "۔", as the language writes it
  const sentence = (p) => { const text = pointText(t, p, skillName); return /[.۔]$/.test(text) ? text : `${text}${stop}`; };
  const parts = match.reasons.map(sentence);
  if (match.newWorkerPlace) parts.push(t('jobs.match.newPlace'));
  if (match.goodToKnow.length > 0) parts.push(`${t('jobs.match.goodToKnow')}: ${match.goodToKnow.map(sentence).join(' ')}`);
  return parts.join(' ');
}
