// Module 5: regions and the minimum wage reference. Pure functions, no database,
// no real clock (`now` is always passed in).
import { describe, test, expect } from 'vitest';
import { CITY_REGIONS, REGIONS, REGION_CODES, canonicalCity, marketCity, regionOf } from '../../config/regions.js';
import { GENERAL_SOURCE, WAGE_CHECKED_ON, WAGE_REFERENCES } from '../../config/wageReferences.js';
import { dailyFromMonthly, hourlyFromMonthly, referenceAge, roundHalfUp, wageReferenceFor, wageReferenceTable } from '../../services/wage/wageReference.js';

describe('regionOf: a city to its region (never a guess)', () => {
  test.each([
    ['Islamabad', 'ICT'],
    [' islamabad ', 'ICT'],
    ['اسلام آباد', 'ICT'],
    ['اسلام‌آباد', 'ICT'], // with an invisible joiner instead of the space
    ['Rawalpindi', 'PB'],
    ['pindi', 'PB'],
    ['راولپنڈی', 'PB'],
    ['RAWAL   PINDI', 'PB'],
    ['Karachi', 'SD'],
    ['کراچی', 'SD'],
    ['Peshawar', 'KP'],
    ['Quetta', 'BA'],
    ['Gilgit', 'GB'],
    ['Muzaffarabad', 'AJK'],
    ['Mirpur', 'AJK'],
    ['Mirpur Khas', 'SD'],
    ['Nawabshah', 'SD'],
    ['Shaheed Benazirabad', 'SD'],
    ['D.G. Khan', 'PB'],
    ['Wah Cantt.', 'PB'],
    ['Mingora', 'KP'],
    ['Swat', 'KP'],
  ])('%s -> %s', (city, region) => {
    expect(regionOf(city)).toBe(region);
  });

  test.each([['Chak 45'], [''], ['   '], [null], [undefined], ['London']])('%s -> null', (city) => {
    expect(regionOf(city)).toBeNull();
  });

  test('Arabic letter variants are read as the Urdu letters (ك -> ک, ي -> ی)', () => {
    expect(regionOf('كراچی')).toBe('SD');
  });

  test('every main city is in the table, and every region has names in three languages', () => {
    const needed = ['Islamabad', 'Rawalpindi', 'Lahore', 'Faisalabad', 'Multan', 'Gujranwala', 'Sialkot', 'Bahawalpur', 'Sargodha', 'Sheikhupura', 'Gujrat', 'Jhelum',
      'Sahiwal', 'Okara', 'Kasur', 'Rahim Yar Khan', 'Dera Ghazi Khan', 'Attock', 'Chakwal', 'Wah Cantt', 'Taxila', 'Murree', 'Karachi', 'Hyderabad', 'Sukkur', 'Larkana',
      'Nawabshah', 'Mirpur Khas', 'Peshawar', 'Mardan', 'Abbottabad', 'Mingora', 'Kohat', 'Dera Ismail Khan', 'Nowshera', 'Mansehra', 'Haripur', 'Bannu', 'Quetta', 'Gwadar',
      'Turbat', 'Khuzdar', 'Gilgit', 'Skardu', 'Muzaffarabad', 'Mirpur'];
    const listed = CITY_REGIONS.map((c) => c.city);
    for (const city of needed) expect(listed, city).toContain(city);
    for (const c of CITY_REGIONS) expect(regionOf(c.ur), c.ur).toBe(c.region);
    expect(REGION_CODES).toEqual(['ICT', 'PB', 'SD', 'KP', 'BA', 'GB', 'AJK']);
    for (const code of REGION_CODES) for (const lang of ['en', 'ur', 'ur-Latn']) expect(REGIONS[code][lang]).toBeTruthy();
  });

  test('canonicalCity and marketCity: "Pindi" and "Rawalpindi" are the same market; an unknown city keeps its own form', () => {
    expect(canonicalCity('pindi')).toBe('Rawalpindi');
    expect(marketCity('Pindi')).toBe(marketCity('راولپنڈی'));
    expect(canonicalCity('Chak 45')).toBeNull();
    expect(marketCity(' Chak  45 ')).toBe(marketCity('chak 45'));
  });
});

describe('the minimum wage references: exactly the team\'s figures', () => {
  // Data correction of 23 Nov 2026 (the team's re-check): Balochistan and Khyber Pakhtunkhwa now hold the NOTIFIED
  // figures (BA Rs 37,000 from 1 Jul 2024, KP Rs 40,000 from 1 Jul 2025), each with its one named source.
  // Data correction of 14 Dec 2026 (checked again): Balochistan is Rs 40,700 from 1 Jul 2026, notified 20 Nov 2026.
  // ICT, KP and PB were checked again on the same day and keep their figures; SD was not checked again.
  test('the config holds exactly the team\'s table (corrected 23 Nov 2026 for KP and 14 Dec 2026 for BA), each with sources and its checkedOn', () => {
    const table = Object.fromEntries(Object.entries(WAGE_REFERENCES).map(([k, r]) => [k, [r.monthly, r.effectiveFrom, r.status, r.statusDate]]));
    expect(table).toEqual({
      ICT: [40700, '2026-07-01', 'notified', '2026-08-19'],
      SD: [43000, '2026-07-01', 'notified', '2026-08-17'],
      PB: [40000, '2025-07-01', 'notified', '2025-09-08'],
      KP: [40000, '2025-07-01', 'notified', null],
      BA: [40700, '2026-07-01', 'notified', '2026-11-20'],
      GB: [null, null, 'none', null],
      AJK: [null, null, 'none', null],
    });
    expect(WAGE_REFERENCES.KP.notifiedFound).toBeNull();
    expect(WAGE_REFERENCES.BA.notifiedFound).toBeNull();
    // KP keeps the budget announcement only as a note; BA's note says what was not confirmed (one source, no official text seen)
    expect(WAGE_REFERENCES.KP.statusNote).toBe('Rs 45,000 announced in the 2026-27 budget; notification not found (checked 14 Dec 2026)');
    expect(WAGE_REFERENCES.KP.sources).toEqual([{ title: 'Profit, KP notification of Rs 40,000', url: 'https://profit.pakistantoday.com.pk/2025/09/10/kp-govt-notifies-rs40000-minimum-monthly-wage-for-workers' }]);
    expect(WAGE_REFERENCES.BA.sources).toEqual([{ title: 'WageIndicator, "Minimum Wage Increased in Balochistan, Pakistan, from 1 July 2026 - November 23, 2026"', url: 'https://wageindicator.org/ai/work/minimum-wage/updates/2026/minimum-wage-increased-in-balochistan-pakistan-from-1-july-2026-november-23-2026/' }]);
    expect(WAGE_REFERENCES.BA.statusNote).toBe('Only one source found (checked 14 Dec 2026). One sentence of that page names Sindh by mistake; its title, address and figures are for Balochistan. The official notification was not seen.');
    const checked = { ICT: '2026-12-14', SD: '2026-11-19', PB: '2026-12-14', KP: '2026-12-14', BA: '2026-12-14' };
    for (const code of ['ICT', 'SD', 'PB', 'KP', 'BA']) {
      const r = WAGE_REFERENCES[code];
      expect(r.region).toBe(code);
      expect(r.checkedOn).toBe(checked[code]);
      expect(r.sources.length).toBeGreaterThanOrEqual(['KP', 'BA'].includes(code) ? 1 : 2);
      for (const s of r.sources) {
        expect(s.title.length).toBeGreaterThan(5);
        expect(s.url).toMatch(/^https:\/\//);
      }
    }
    expect(WAGE_CHECKED_ON).toBe('2026-11-19');
    expect(GENERAL_SOURCE.url).toBe('https://fafen.org/minimum-wage-in-pakistan-laws-process-and-current-rates/');
    expect(Object.isFrozen(WAGE_REFERENCES.ICT.sources)).toBe(true);
  });

  // daily = round(monthly / 26), hourly = round(monthly / 26 / 8), halves up:
  //   ICT 40700 / 26 = 1565.38 -> 1565;  40700 / 208 = 195.67 -> 196
  //   PB  40000 / 26 = 1538.46 -> 1538;  40000 / 208 = 192.31 -> 192
  //   SD  43000 / 26 = 1653.85 -> 1654;  43000 / 208 = 206.73 -> 207
  //   KP  40000 as PB (the notified figure, corrected 23 Nov 2026)
  //   BA  40700 as ICT (the notified figure, corrected 14 Dec 2026)
  test.each([
    ['ICT', 40700, 1565, 196],
    ['PB', 40000, 1538, 192],
    ['SD', 43000, 1654, 207],
    ['KP', 40000, 1538, 192],
    ['BA', 40700, 1565, 196],
  ])('%s: Rs %i a month -> Rs %i a day, Rs %i an hour', (region, monthly, daily, hourly) => {
    expect(dailyFromMonthly(monthly)).toBe(daily);
    expect(hourlyFromMonthly(monthly)).toBe(hourly);
    expect(wageReferenceFor(region)).toMatchObject({ region, monthly, daily, hourly });
  });

  test('the Punjab and Sindh 2025 notifications state Rs 1,538 a day and Rs 192 an hour for Rs 40,000 (the rule matches)', () => {
    expect([dailyFromMonthly(40000), hourlyFromMonthly(40000)]).toEqual([1538, 192]);
  });

  test('halves up: 2.5 -> 3, 2.4999 -> 2; GB, AJK, an unknown region and null have no reference', () => {
    expect(roundHalfUp(2.5)).toBe(3);
    expect(roundHalfUp(2.4999)).toBe(2);
    expect(wageReferenceFor('GB')).toBeNull();
    expect(wageReferenceFor('AJK')).toBeNull();
    expect(wageReferenceFor('XX')).toBeNull();
    expect(wageReferenceFor(null)).toBeNull();
  });
});

describe('referenceAge: the age of a figure is visible, with an injected `now`', () => {
  const ref = { checkedOn: '2026-11-19' };
  test('the same day: 0 days, not stale; 365 days later: not stale; 366 days later: stale', () => {
    expect(referenceAge(ref, new Date('2026-11-19T10:00:00Z'))).toEqual({ checkedOn: '2026-11-19', days: 0, stale: false });
    // 2026-11-19 00:00 Pakistan = 2026-11-18 19:00 UTC; + 365 days = 2027-11-18 19:00 UTC
    expect(referenceAge(ref, new Date('2027-11-18T19:00:00Z'))).toMatchObject({ days: 365, stale: false });
    expect(referenceAge(ref, new Date('2027-11-19T19:00:00Z'))).toMatchObject({ days: 366, stale: true });
  });
  test('a custom limit, a missing date counts as stale, and `now` is required', () => {
    expect(referenceAge(ref, new Date('2026-12-20T12:00:00Z'), 30)).toMatchObject({ days: 31, stale: true });
    expect(referenceAge({ checkedOn: null }, new Date('2026-11-19T10:00:00Z')).stale).toBe(true);
    expect(() => referenceAge(ref)).toThrow(/now/);
    expect(() => referenceAge(ref, new Date('nope'))).toThrow(/now/);
  });
  test('wageReferenceTable: every region in order, "none" for GB and AJK, the age at `now`, anyStale', () => {
    const fresh = wageReferenceTable(new Date('2026-12-15T12:00:00Z'));
    expect(fresh.regions.map((r) => [r.region, r.status, r.daily, r.hourly])).toEqual([
      ['ICT', 'notified', 1565, 196], ['PB', 'notified', 1538, 192], ['SD', 'notified', 1654, 207], ['KP', 'notified', 1538, 192], ['BA', 'notified', 1565, 196], ['GB', 'none', null, null], ['AJK', 'none', null, null],
    ]);
    expect(fresh.anyStale).toBe(false);
    expect(fresh.regions.find((r) => r.region === 'KP')).toMatchObject({ notifiedFound: null, checkedOn: '2026-12-14', ageDays: 1 });
    expect(fresh.regions.find((r) => r.region === 'BA')).toMatchObject({ monthly: 40700, effectiveFrom: '2026-07-01', statusDate: '2026-11-20', checkedOn: '2026-12-14', ageDays: 1 });
    expect(fresh.regions.find((r) => r.region === 'SD')).toMatchObject({ checkedOn: '2026-11-19', ageDays: 26 }); // not checked again: still the oldest check
    expect(fresh).toMatchObject({ checkedOn: '2026-11-19', workingDaysPerMonth: 26, hoursPerDay: 8, staleAfterDays: 365 });
    const old = wageReferenceTable(new Date('2028-01-01T12:00:00Z'));
    expect(old.anyStale).toBe(true);
    expect(old.regions.find((r) => r.region === 'GB').stale).toBe(false); // no figure: nothing to be stale
  });
});
