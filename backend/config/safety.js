// Module 10: the safety list "Before you start", which items belong to which work, and where each sentence comes from. The texts are in the
// website's dictionaries (safety.items.<id>, safety.help.<id>); the sources were looked up on 28 Dec 2026. A test checks that every item
// has its text in three languages and a source.
import { CATEGORY_IDS, SKILLS } from './skillTaxonomy.js';
import { NO_CODE_REASONS, REPORT_KINDS, REPORT_REPLIES, VISITS } from './visits.js';

export const SAFETY_SOURCES = Object.freeze({
  A: { title: 'HSE, Work near electricity', url: 'https://www.hse.gov.uk/electricity/nearelectric.htm' },
  B: { title: 'OSHA QuickCard 3246, Portable Ladder Safety', url: null },
  C: { title: 'HSE, Managing confined spaces on farms (AIS26); Confined spaces: a brief guide (INDG258)', url: null },
  D: { title: 'Daily Times (SNGPL, helpline 1199); ARY News, December 2026 (SSGC, helpline 1199)', url: 'https://dailytimes.com.pk/1252185' },
  E: { title: 'CDC, Cleaning and Disinfecting with Bleach', url: 'https://www.cdc.gov/hygiene' },
  F: { title: 'OSHA 29 CFR 1926.102(a)', url: null },
  G: { title: 'HSE, Good handling technique', url: 'https://www.hse.gov.uk/msd/manual-handling/good-handling-technique.htm' },
  H: { title: 'OSHA, Water. Rest. Shade', url: 'https://www.osha.gov/heat-exposure/water-rest-shade' },
  I: { title: 'NHS 111 Wales, First aid', url: null },
  J: { title: 'NHS, Burns and scalds: treatment; First aid', url: null },
});

// important: when the worker says "Not possible here", the page says "Stop. Do not start yet."
const item = (id, source, important = false) => ({ id, source, important });
export const SAFETY_ITEMS = Object.freeze([
  item('power_off', 'A', true), item('power_tested', 'A', true), item('wires_in_wall', 'A'), item('ladder', 'B'), item('ladder_wires', 'B', true), item('tank', 'C', true),
  item('gas', 'D', true), item('chemicals', 'E'), item('eyes', 'F'), item('lifting', 'G'), item('water_rest', 'H'),
]);
export const SAFETY_ITEM_IDS = Object.freeze(SAFETY_ITEMS.map((i) => i.id));

export const FIRST_HELP = Object.freeze([{ id: 'shock', source: 'I' }, { id: 'burn', source: 'J' }, { id: 'bleeding', source: 'J' }, { id: 'tank', source: 'C' }, { id: 'gas', source: 'D' }]);

export const TRADE_ITEMS = Object.freeze({
  electrical_solar: ['power_off', 'power_tested', 'ladder', 'ladder_wires'],
  ac_appliance_repair: ['power_off', 'power_tested', 'ladder', 'lifting'],
  plumbing_sanitary: ['tank', 'chemicals', 'wires_in_wall'],
  construction_masonry: ['ladder', 'eyes', 'lifting', 'water_rest'],
  carpentry_woodwork: ['eyes', 'wires_in_wall', 'lifting'],
  painting_renovation: ['ladder', 'ladder_wires', 'chemicals'],
  home_maintenance: ['power_off', 'ladder', 'wires_in_wall'],
  domestic_work: ['chemicals', 'lifting'],
  moving_loading: ['lifting', 'water_rest'],
});
// A skill with a list of its own (instead of the list of its trade)
export const SKILL_ITEMS = Object.freeze({
  elec_solar: [...TRADE_ITEMS.electrical_solar, 'water_rest'],
  plumb_geyser: ['gas', 'power_off', 'ladder'],
  plumb_pump: ['power_off', 'power_tested', 'tank'],
  paint_exterior: [...TRADE_ITEMS.painting_renovation, 'water_rest'],
  dom_cooking: ['gas'],
  dom_eldercare: ['lifting'],
  dom_childcare: [],
});
export const OTHER_ITEMS = Object.freeze(['ladder', 'lifting']); // a skill that the worker wrote himself

export const itemsFor = ({ skillId = null, category = null } = {}) => [...(SKILL_ITEMS[skillId] ?? TRADE_ITEMS[category] ?? OTHER_ITEMS)];

// GET /api/meta/safety: ids and numbers only, the same for everybody
export const publicSafety = () => ({
  items: SAFETY_ITEMS.map((i) => ({ ...i })), firstHelp: FIRST_HELP.map((h) => ({ ...h })), sources: structuredClone(SAFETY_SOURCES),
  trades: Object.fromEntries(CATEGORY_IDS.map((c) => [c, [...TRADE_ITEMS[c]]])),
  skills: Object.fromEntries(SKILLS.filter((s) => SKILL_ITEMS[s.id]).map((s) => [s.id, [...SKILL_ITEMS[s.id]]])),
  other: [...OTHER_ITEMS],
  noCode: [...NO_CODE_REASONS], reportKinds: [...REPORT_KINDS], replies: [...REPORT_REPLIES],
  limits: { reportText: VISITS.REPORT_TEXT_MAX, openReports: VISITS.MAX_OPEN_REPORTS, reportDays: VISITS.REPORT_DAYS_AFTER_CLOSE, savedRadius: VISITS.SAVED_RADIUS_MAX },
});
