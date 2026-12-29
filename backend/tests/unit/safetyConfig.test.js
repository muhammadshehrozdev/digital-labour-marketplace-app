// Module 10: the safety list. Every item has a source and its text in three languages, every trade its list (config/safety.js).
import { describe, test, expect } from 'vitest';
import { FIRST_HELP, OTHER_ITEMS, SAFETY_ITEMS, SAFETY_ITEM_IDS, SAFETY_SOURCES, SKILL_ITEMS, TRADE_ITEMS, itemsFor, publicSafety } from '../../config/safety.js';
import { CATEGORY_IDS, SKILL_IDS } from '../../config/skillTaxonomy.js';

describe('the safety list', () => {
  test('every item and every first-help card has a source; every source is used', () => {
    const used = [...SAFETY_ITEMS, ...FIRST_HELP].map((x) => x.source);
    for (const s of used) expect(SAFETY_SOURCES[s]?.title, s).toBeTruthy();
    expect(new Set(used)).toEqual(new Set(Object.keys(SAFETY_SOURCES)));
    for (const { url } of Object.values(SAFETY_SOURCES)) if (url) expect(url).toMatch(/^https:\/\//);
  });
  test('the important ones: electricity, wires near the ladder, the tank, gas', () => {
    expect(SAFETY_ITEMS.filter((i) => i.important).map((i) => i.id)).toEqual(['power_off', 'power_tested', 'ladder_wires', 'tank', 'gas']);
  });
  test('every trade has a list; every list has known items, none twice', () => {
    expect(Object.keys(TRADE_ITEMS).sort()).toEqual([...CATEGORY_IDS].sort());
    for (const id of Object.keys(SKILL_ITEMS)) expect(SKILL_IDS, id).toContain(id);
    for (const list of [...Object.values(TRADE_ITEMS), ...Object.values(SKILL_ITEMS), OTHER_ITEMS]) {
      expect(new Set(list).size).toBe(list.length);
      for (const id of list) expect(SAFETY_ITEM_IDS).toContain(id);
    }
  });
  test('the list of one booking: the skill first, then the trade, then "anything else"', () => {
    expect(itemsFor({ skillId: 'elec_wiring', category: 'electrical_solar' })).toEqual(['power_off', 'power_tested', 'ladder', 'ladder_wires']);
    expect(itemsFor({ skillId: 'elec_solar', category: 'electrical_solar' })).toEqual(['power_off', 'power_tested', 'ladder', 'ladder_wires', 'water_rest']);
    expect(itemsFor({ skillId: 'plumb_geyser', category: 'plumbing_sanitary' })).toEqual(['gas', 'power_off', 'ladder']);
    expect(itemsFor({ skillId: 'dom_childcare', category: 'domestic_work' })).toEqual([]);
    expect(itemsFor({ skillId: 'custom', category: null })).toEqual(['ladder', 'lifting']);
  });
  test('the public answer: ids, numbers and sources only', () => {
    const p = publicSafety();
    expect(Object.keys(p)).toEqual(['items', 'firstHelp', 'sources', 'trades', 'skills', 'other', 'noCode', 'reportKinds', 'replies', 'limits']);
    p.items[0].important = false; // a copy
    expect(SAFETY_ITEMS[0].important).toBe(true);
  });
});
