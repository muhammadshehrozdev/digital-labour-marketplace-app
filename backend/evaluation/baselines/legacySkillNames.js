// The skill names of the baseline profiler (legacyProfiler.js) -> taxonomy ids, so its answers can be compared
// with the rule-based extractor.
import { categoryIdFrom, SKILLS } from '../../config/skillTaxonomy.js';

export const LEGACY_SKILL_MAP = Object.freeze({
  'residential & commercial wiring': 'elec_wiring',
  'solar panel & inverter installation': 'elec_solar',
  'ups & battery backup setup': 'elec_ups',
  'db board & circuit breaker fixing': 'elec_db',
  'switchboard, socket & fan installation': 'elec_fittings',
  'generator changeover & ats wiring': 'elec_generator',
  'earthing & electrical safety testing': 'elec_earthing',
  '3-phase industrial load balancing': 'elec_3phase',
  'pprc & upvc pipe fitting': 'plumb_pipe',
  'water leak detection & repair': 'plumb_leak',
  'bathroom & sanitary fixture installation': 'plumb_fixtures',
  'gas & electric geyser installation': 'plumb_geyser',
  'water pump & pressure motor setup': 'plumb_pump',
  'drainage & sewerage line unblocking': 'plumb_drain',
  'custom wardrobe & kitchen cabinets': 'carp_cabinets',
  'door, window & frame fitting': 'carp_doors',
  'smart & mechanical door lock installation': 'carp_locks',
  'furniture repair & restoration': 'carp_furniture',
  'wood polishing & laminate finishing': 'carp_polish',
  'brickwork & structural masonry': 'mason_brick',
  'wall & ceiling plastering': 'mason_plaster',
  'ceramic tile & marble flooring': 'mason_tile',
  'concrete slab & foundation work': 'mason_concrete',
  'roof waterproofing & damp repair': 'mason_waterproof',
  'split & inverter ac installation': 'ac_install',
  'ac gas charging & leak testing': 'ac_gas',
  'ac master service & chemical wash': 'ac_service',
  'refrigerator & deep freezer repair': 'ac_fridge',
  'automatic washing machine repair': 'ac_washing',
  'interior plastic emulsion & distemper': 'paint_interior',
  'exterior weather shield coating': 'paint_exterior',
  'wall putty, base prep & primer': 'paint_putty',
  'decorative texture & wallpaper fixing': 'paint_texture',
});

const slugify = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

export function mapLegacySkillName(name, fallbackCategory) {
  const key = String(name).trim().toLowerCase();
  const id = LEGACY_SKILL_MAP[key] ?? SKILLS.find((s) => s.name.toLowerCase() === key)?.id;
  if (id) {
    const s = SKILLS.find((x) => x.id === id);
    return { skillId: s.id, name: s.name, category: s.category, custom: false };
  }
  const slug = slugify(key);
  const category = categoryIdFrom(fallbackCategory);
  if (!slug || !category) return null; // cannot be kept meaningfully (reported, not saved)
  return { skillId: `custom-${slug}`, name: String(name).trim().slice(0, 60), category, custom: true };
}
