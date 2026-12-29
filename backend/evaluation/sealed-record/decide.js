// The four hypotheses, applied to the numbers of a run..
import { RULES } from './config.js';

// Left out of H1 from the start: the design cannot promise these without receipts (power 2 only).
export const LEFT_OUT = Object.freeze(['old_copy|2|middle', 'old_copy|2|newest', 'newest_deleted|2|newest', 'record_deleted|2|newest']);

const found = (c) => c.changed + c.incomplete;

export function decide({ honest, invented, attacks, receipts }) {
  const { first, second } = honest;
  const cells = Object.entries(attacks);
  const h1 = cells.filter(([id]) => !id.includes('|3|') && !LEFT_OUT.includes(id));
  const h4 = cells.filter(([, a]) => 'named' in a);
  const h2 = [
    [first.sealed + first.none === first.bookings && first.logOk === first.checks, `(a) first honest world: ${first.bookings - first.sealed - first.none} of ${first.bookings} checks of a booking were not "sealed"; the log was in order in ${first.logOk} of ${first.checks} checks`],
    [second.changed === 0, `(b) second honest world: ${second.changed} of ${second.bookings} checks of a booking said "changed"`],
    [first.receiptsWrong + second.receiptsWrong === 0, `(c) ${first.receiptsWrong + second.receiptsWrong} of ${first.receipts + second.receipts} checks of an honest receipt did not say "match"`],
    [invented.accepted === 0, `(d) ${invented.accepted} of ${invented.tried} invented receipts were accepted`],
  ];
  const h3 = receipts[RULES.H3_LATER].people[RULES.H3_SHARE].mean;
  const list = [
    { id: 'H1', text: `the check of the website finds every attack of power 1 and 2 (${h1.length} cells, ${LEFT_OUT.length} left out from the start)`, failed: h1.filter(([, a]) => Math.abs(found(a.sealed) - 1) > 1e-9).map(([id, a]) => `${id}: ${found(a.sealed)}`) },
    { id: 'H2', text: 'no false alarm, and no invented receipt is accepted', failed: h2.filter(([ok]) => !ok).map(([, text]) => text), parts: h2.map(([ok, text]) => ({ met: ok, text })) },
    { id: 'H3', text: `if ${RULES.H3_SHARE * 100}% of the people check their receipts, a price change with the key is found with a mean chance of at least ${RULES.H3_MIN} when there are ${RULES.H3_LATER} later bookings: ${h3.toFixed(3)}`, failed: h3 >= RULES.H3_MIN ? [] : [`${h3}`], value: h3 },
    { id: 'H4', text: `the right part or photo is named for every attack of power 1 that changes one (${h4.length} cells)`, failed: h4.filter(([, a]) => a.named !== 1).map(([id, a]) => `${id}: ${a.named}`) },
  ];
  return list.map((h) => ({ ...h, met: h.failed.length === 0 }));
}
