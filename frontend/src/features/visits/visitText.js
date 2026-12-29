// Module 10: pictures and small helpers of the arrival and safety screens. The server decides every button (visitActions).
import {
  Bandage, Cable, CircleHelp, Cylinder, Droplet, Droplets, Flame, FlaskConical, Glasses, HandMetal, Hourglass, KeyRound, MapPin, Megaphone, PackageOpen, PhoneOff, PlugZap,
  PowerOff, Rows4, ShieldAlert, TriangleAlert, UserCheck, UserX, Zap,
} from 'lucide-react';

export const ITEM_ICONS = Object.freeze({
  power_off: PowerOff, power_tested: PlugZap, wires_in_wall: Cable, ladder: Rows4, ladder_wires: Zap, tank: Cylinder, gas: Flame, chemicals: FlaskConical, eyes: Glasses, lifting: PackageOpen, water_rest: Droplets,
});
// The app needs these two lists without internet, so they are here too; a test compares them with backend/config/safety.js.
export const IMPORTANT_ITEMS = Object.freeze(['power_off', 'power_tested', 'ladder_wires', 'tank', 'gas']);
export const FIRST_HELP = Object.freeze(['shock', 'burn', 'bleeding', 'tank', 'gas']);
export const HELP_ICONS = Object.freeze({ shock: Zap, burn: Flame, bleeding: Bandage, tank: Cylinder, gas: TriangleAlert });
export const NO_CODE_ICONS = Object.freeze({ nobody_home: UserX, refuses: HandMetal, phone_off: PhoneOff, other: CircleHelp });
export const REPORT_ICONS = Object.freeze({ injury: Bandage, danger: TriangleAlert, threat: ShieldAlert, other: Megaphone });
export const PROOF_ICONS = Object.freeze({ code: KeyRound, customer: UserCheck, place: MapPin, word: Hourglass });
export const DROP_ICON = Droplet;

export const isProven = (day) => ['code', 'customer'].includes(day?.proof);
// The clock of Pakistan, like the days themselves
export const clock = (formatDate, at) => formatDate(at, { timeStyle: 'short', timeZone: 'Asia/Karachi' });
export const clockAndDay = (formatDate, at) => formatDate(at, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Karachi' });

// How long a day of work was, or null when the end is not known
export function timeAtWork(day) {
  if (!day.end) return null;
  const minutes = Math.max(0, Math.round((new Date(day.end.pressedAt) - new Date(day.pressedAt)) / 60000));
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

// What a press has become, as a key of visits.flow.result
export function resultKey(arrival) {
  if (isProven(arrival)) return 'confirmed';
  if (arrival?.codeDidNotFit) return 'code_did_not_fit';
  return ['near', 'far', 'unclear', 'no_saved_place'].includes(arrival?.place) ? arrival.place : 'word';
}

const base = (viewer, id) => (viewer === 'worker' ? `/worker/jobs/${id}` : `/bookings/${id}`);
export const arrivePath = (id) => `/worker/jobs/${id}/arrive`;
export const tellAdminPath = (viewer, id, kind) => `${base(viewer, id)}/tell-admin${kind ? `?kind=${kind}` : ''}`;
export const problemPath = (viewer, id) => `${base(viewer, id)}/problem`;

// A name for one press, so that the server saves it once however often it is sent. crypto.randomUUID needs https (or this computer).
export function newClientId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
