// The long-run market: one job a day; the customer picks from the first five; the
// outcome feeds the production reputation engine, so today's order changes tomorrow's numbers.
import { DAY_MS, MARKET, SIM, SIM_NOW } from './config.js';
import { TODAY } from './methods.js';
import { gini } from './metrics.js';
import { acceptChance, closeBooking, createJob, createWorker, platformRate, refreshReputation, stream, trueChance } from './simulate.js';
import { matchCandidate } from '../../services/matching/factors.js';
import { sortCandidates, withNewWorkerPlace } from '../../services/matching/rank.js';
import { newWorkerRank } from '../../services/reputation/matchingSignals.js';
import { mean } from '../reputation/metrics.js';

const attention = (place) => 1 / Math.log2(place + 1);

// weights + place: Best match; order: one of today's orders by its name.
export function runMarket({ seed, weights = null, place = false, order = null, market = MARKET }) {
  const newAtStart = Math.round(market.workers * market.shareNew);
  const join = (index, day, isNew) => {
    const person = createWorker(seed, index, { ...SIM, shareNew: isNew ? 1 : 0 });
    return { ...person, isNewcomer: isNew, joined: day, exposure: 0, shown: false, firstJob: null };
  };
  const workers = Array.from({ length: market.workers }, (_, i) => join(i, 0, i < newAtStart));
  const chances = [];

  for (let day = 0; day < market.jobs; day += 1) {
    if (day > 0 && day % market.joinEvery === 0) workers.push(join(workers.length, day, true));
    const now = new Date(SIM_NOW.getTime() + day * DAY_MS);
    const { job, query } = createJob(seed, 1000 + day);
    const status = stream(seed, 'marketStatus', day);
    const baseRate = platformRate(workers);
    const newWorkerValue = newWorkerRank(baseRate);
    const people = new Map();
    const candidates = workers.map((w) => {
      const [u, b] = [status.next(), status.next()];
      w.profile.availability = u < SIM.available ? 'Available' : u < SIM.available + SIM.busy ? 'Busy' : 'Offline';
      const booked = b < SIM.bookedThen;
      refreshReputation(w, now, baseRate); // as the website's daily refresh
      const c = matchCandidate({ query, worker: w.profile, newWorkerValue, dayBookings: booked ? [{ timeSlot: 'any' }] : [] });
      people.set(c.id, { w, booked });
      return c;
    });

    let list;
    if (order) list = [...candidates].sort(TODAY[order].compare);
    else {
      const sorted = sortCandidates(candidates, weights);
      list = (place ? withNewWorkerPlace(sorted, job._id) : sorted).map((e) => e.candidate);
    }
    const five = list.slice(0, market.shown).map((c) => people.get(c.id));
    five.forEach(({ w }, i) => { w.exposure += attention(i + 1); w.shown = true; });

    // the customer picks one of the first five, the higher places more often
    const total = five.reduce((s, _, i) => s + attention(i + 1), 0);
    let u = stream(seed, 'marketChoice', day).next() * total;
    let picked = 0;
    while (picked < five.length - 1 && u >= attention(picked + 1)) { u -= attention(picked + 1); picked += 1; }
    const { w, booked } = five[picked];
    chances.push(trueChance(w, query.skillIds, booked));

    const rng = stream(seed, 'marketOutcome', day);
    const accepts = rng.next() < acceptChance(w, booked, SIM);
    const offered = w.profile.skills.map((x) => x.skillId).filter((id) => query.skillIds.length === 0 || query.skillIds.includes(id));
    if (!accepts || offered.length === 0) continue; // declined: counts nothing
    const done = closeBooking(w, { skillId: rng.pick(offered), at: now, id: `${w.profile._id}-m${day}`, rng }, SIM);
    if (done && w.firstJob === null) w.firstJob = day;
  }

  const early = workers.filter((w) => w.joined <= market.jobs / 2);
  const newcomers = early.filter((w) => w.isNewcomer);
  return {
    meanChance: mean(chances),
    firstJobShare: newcomers.filter((w) => w.firstJob !== null && w.firstJob - w.joined < market.firstJobWithin).length / newcomers.length,
    neverShownShare: newcomers.filter((w) => !w.shown).length / newcomers.length,
    giniExposure: gini(early.map((w) => w.exposure / (market.jobs - w.joined))),
  };
}
