// The simulated year: bookings with their steps, their records and the audit log, all made with the production functions
// through ledger.js. Everything comes from the seed, so the same year can be made again and stopped earlier (attack `old_copy`).
import { createRng } from '../reputation/rng.js';
import { DURATIONS, EXTRA_WORK_RULE, MATERIALS, PAYMENT_METHODS, PAYMENT_TIMINGS, UNITS, VISIT_CHARGES } from '../../config/workTerms.js';
import { checkRecord, indexLog, receiptOf } from '../../services/record/check.js';
import { keyRing, sealKeyFromSeed } from '../../services/record/seal.js';
import { DAY, HOUR, RECEIPTS, SIM } from './config.js';
import { createLedger } from './ledger.js';

const AREAS = ['G-9 Markaz', 'Satellite Town', 'F-10', 'Bahria Phase 7', 'I-8', 'Saddar'];
const WORKS = ['دو کمروں کی وائرنگ', 'Kitchen tap is leaking', 'Paint one room', 'AC service and gas', 'دروازہ ٹھیک کرنا ہے', 'Bathroom tiles, 3 metres'];
const SKILLS = [['elec_wiring', 'House wiring', 'electrical_solar'], ['plumb_leak', 'Leak repair', 'plumbing_sanitary'], ['paint_interior', 'Interior painting', 'painting_finishing']];
const OTHER_ACTIONS = ['identity.verified', 'evidence.uploaded', 'evidence.approved', 'review.created', 'user.status_changed'];

const hex = (rng, digits) => { let s = ''; while (s.length < digits) s += rng.int(0, 0xffffff).toString(16).padStart(6, '0'); return s.slice(0, digits); };
const seedKey = (rng) => sealKeyFromSeed(Buffer.from(hex(rng, 64), 'hex').toString('base64'));
const codeOf = (number) => `BK-2029-${String(number).padStart(6, '0')}`;
const objectId = (at, number) => Math.floor(at / 1000).toString(16).padStart(8, '0') + number.toString(16).padStart(16, '0');

function makePeople(rng) {
  const person = (kind) => (_, i) => ({ id: objectId(SIM.yearStart - DAY, (kind === 'worker' ? 0x2000 : 0x1000) + i), name: `${kind === 'worker' ? 'Worker' : 'Customer'} ${i + 1}`, ...(kind === 'worker' ? { profile: objectId(SIM.yearStart - DAY, 0x3000 + i), idCode: `DLM-2029-${String(i + 1).padStart(4, '0')}` } : {}) });
  const people = { customers: Array.from({ length: SIM.customers }, person('customer')), workers: Array.from({ length: SIM.workers }, person('worker')) };
  const changes = rng.shuffle([...people.customers, ...people.workers]).slice(0, SIM.nameChanges).map((p) => ({ id: p.id, at: SIM.yearStart + rng.next() * SIM.bookingDays * DAY, name: `${p.name} (new name)` }));
  return { ...people, changes };
}

export const TERM_FIELDS = ['amount', 'unit', 'quantity', 'total', 'duration', 'materials', 'advance', 'paymentTiming', 'paymentMethod', 'visitCharge', 'extraWork', 'note'];
function drawTerms(rng) {
  const unit = rng.pick(UNITS);
  const quantity = unit === 'job' ? 1 : rng.int(1, 6);
  const amount = rng.int(10, 120) * 100;
  return {
    amount, unit, quantity, total: amount * quantity, duration: unit === 'job' ? rng.pick([null, ...DURATIONS]) : null, materials: rng.pick([null, ...MATERIALS]),
    advance: rng.pick([null, 0, 500, 1000]), paymentTiming: rng.pick([null, ...PAYMENT_TIMINGS]), paymentMethod: rng.pick([null, ...PAYMENT_METHODS]), visitCharge: rng.pick([null, ...VISIT_CHARGES]), extraWork: EXTRA_WORK_RULE, note: rng.pick(['', 'Bring a ladder']),
  };
}
const snapshot = (terms) => Object.fromEntries(TERM_FIELDS.map((k) => [k, terms[k]]));

// The steps of one booking: [{ at, keys, run(world) }] in the order of time. run() changes the booking and writes the website's own log
// entries; `keys` are the entries that the record gets for this step. The last one has `end: true`.
function planBooking(rng, number, createdAt, people, bookings) {
  const last = number === bookings;
  const code = codeOf(number);
  const customer = rng.pick(people.customers);
  const worker = rng.pick(people.workers);
  const [skillId, skillName, category] = rng.pick(SKILLS);
  const b = {
    _id: objectId(createdAt, 0x100000 + number), code, customer: customer.id, workerUser: worker.id, worker: worker.profile, skillId, skillName, category,
    description: rng.pick(WORKS), preferredDate: new Date(createdAt + rng.int(1, 5) * DAY).toISOString().slice(0, 10), timeSlot: rng.pick(['morning', 'afternoon', 'evening']),
    city: rng.pick(['Islamabad', 'Rawalpindi']), area: rng.pick(AREAS), jobCode: null, jobTaskType: null, status: 'requested', outcome: null, createdAt: new Date(createdAt),
    acceptedAt: null, customerConfirmedAt: null, workerConfirmedAt: null, completedAt: null, completionMethod: null, closedAt: null,
    terms: { status: 'none', version: 0, agreed: null }, termsHistory: [], payments: [], dispute: { type: null, status: null },
  };
  const steps = [];
  const step = (at, keys, run, extra = {}) => steps.push({ at, keys, run, code, ...extra });
  const actor = (role) => ({ actor: role === 'customer' ? customer.id : worker.id, actorRole: role });
  const other = (role) => (role === 'customer' ? 'worker' : 'customer');
  const about = { targetType: 'Booking', targetId: b._id };

  const offer = (version, by, terms) => (w, at) => {
    b.terms = { ...terms, status: 'proposed', version, proposedBy: by, proposedAt: at, agreed: b.terms.agreed };
    b.termsHistory.push({ version, by, action: 'proposed', at, snapshot: { ...terms } });
    w.log(at, { ...actor(by), ...about, action: 'terms.proposed', toState: 'proposed', reason: `Price terms version ${version} proposed on ${code}`, details: { code, version, amount: terms.amount, unit: terms.unit, total: terms.total } });
  };
  const agree = (version, by) => (w, at) => {
    const terms = snapshot(b.terms);
    b.terms = { ...b.terms, status: 'agreed', agreed: { ...terms, version, agreedAt: at } };
    b.termsHistory.push({ version, by, action: 'agreed', at, snapshot: terms });
    w.log(at, { ...actor(by), ...about, action: 'terms.agreed', fromState: 'proposed', toState: 'agreed', reason: `Price terms version ${version} agreed on ${code}`, details: { code, version } });
  };

  const priced = RECEIPTS.later.includes(bookings - number) || rng.next() < SIM.priceShare;
  const versions = priced ? 1 + Number(rng.next() < SIM.secondVersion) : 0;
  const withRequest = priced && rng.next() < SIM.offerWithRequest;
  const firstBy = withRequest ? 'customer' : rng.pick(['customer', 'worker']);
  const firstTerms = priced ? drawTerms(rng) : null;
  let t = createdAt;
  const later = (minHours, maxHours) => { t += Math.round((minHours + rng.next() * (maxHours - minHours)) * HOUR); return t; };
  step(createdAt, withRequest ? ['offer:1'] : [], (w, at) => {
    w.ledger.addBooking(b, { customerName: customer.name, workerName: worker.name, workerIdCode: worker.idCode });
    if (withRequest) offer(1, 'customer', firstTerms)(w, at);
  });
  step(later(1, 12), [], (_, at) => { b.status = 'accepted'; b.acceptedAt = at; });
  let agreedAt = null;
  for (let version = 1; version <= versions; version += 1) {
    const by = version === 1 ? firstBy : rng.pick(['customer', 'worker']);
    if (version > 1 || !withRequest) step(later(0.2, 5), [`offer:${version}`], offer(version, by, version === 1 ? firstTerms : drawTerms(rng)));
    agreedAt = later(0.2, 8);
    step(agreedAt, [`agreement:${version}`], agree(version, other(by)), { receipt: version === versions });
  }

  // photos, deletions, payments, and the end, in this order of time
  const photos = [];
  let made = 0;
  const addPhotos = (stage) => {
    for (const by of ['worker', 'customer']) {
      const count = last ? rng.int(1, SIM.photosMax) : rng.int(0, SIM.photosMax);
      for (let i = 0; i < count; i += 1) {
        made += 1;
        const photo = { _id: objectId(createdAt, 0x10000000 + number * 100 + made), booking: b._id, by, stage, slot: i + 1, status: 'kept', at: null, sha256: hex(rng, 64), width: 1280, height: rng.int(700, 1280), size: rng.int(60000, 240000), removedAt: null, removedBy: null, removeReason: null };
        photos.push(photo);
        step(later(0.05, 1), [`photo_added:${photo._id}`], (w, at) => { photo.at = at; w.db.photos.get(code).push(photo); w.db.files.set(photo._id, photo.sha256); });
      }
    }
  };
  addPhotos('before');
  later(2, 30);
  addPhotos('after');
  const remove = (photo, status, by, reason) => (w, at) => { Object.assign(photo, { status, removedAt: at, removedBy: by, removeReason: reason }); w.db.files.delete(photo._id); };
  for (const photo of photos) if (!last && rng.next() < SIM.photoDeleted) { photo.deleted = true; step(later(0.05, 1), [`photo_removed:${photo._id}`], remove(photo, 'removed', photo.by, 'own')); }
  const payments = priced ? rng.int(1, SIM.paymentsMax) : 0;
  for (let i = 0; i < payments; i += 1) {
    const payment = { _id: objectId(createdAt, 0x20000000 + number * 100 + i), kind: i === 0 ? 'final' : 'advance', amount: rng.int(5, 60) * 100, method: 'cash', paidOn: b.preferredDate, recordedBy: rng.pick(['customer', 'worker']), recordedAt: null, status: 'awaiting_confirmation', respondedAt: null, disputeReason: null, disputeNote: '' };
    const details = { code, paymentId: payment._id };
    step(later(0.1, 3), [], (w, at) => {
      b.payments.push(Object.assign(payment, { recordedAt: at }));
      w.log(at, { ...actor(payment.recordedBy), ...about, action: 'payment.recorded', toState: 'awaiting_confirmation', reason: `Payment recorded on ${code}`, details: { ...details, kind: payment.kind, amount: payment.amount } });
    });
    const x = rng.next();
    const answer = x < SIM.paymentConfirmed ? 'confirmed' : x < SIM.paymentConfirmed + SIM.paymentDisputed ? 'disputed' : null;
    if (answer) {
      step(later(0.1, 10), [`payment:${payment._id}:${answer}`], (w, at) => {
        Object.assign(payment, { status: answer, respondedAt: at, disputeReason: answer === 'disputed' ? 'wrong_amount' : null });
        w.log(at, { ...actor(other(payment.recordedBy)), ...about, action: `payment.${answer}`, fromState: 'awaiting_confirmation', toState: answer, reason: `Payment ${answer} on ${code}`, details });
      });
    }
  }
  const closeLog = (w, at, by) => w.log(at, { ...by, ...about, action: b.outcome === 'completed' ? 'booking.completed' : 'booking.closed', toState: b.status, reason: `Booking ${code}: ${b.outcome}`, details: { code, outcome: b.outcome, completionMethod: b.completionMethod, worker: b.worker } });
  const press = (role, at) => { b[`${role}ConfirmedAt`] = at; };
  const first = rng.pick(['customer', 'worker']);
  const x = last ? 0 : rng.next();
  if (x < SIM.completed) {
    step(later(0.5, 20), [`work_done:${first}`], (_, at) => press(first, at));
    step(later(0.5, 30), [`work_done:${other(first)}`, 'closed'], (w, at) => {
      press(other(first), at);
      Object.assign(b, { status: 'completed', outcome: 'completed', completionMethod: 'both', completedAt: at, closedAt: at });
      closeLog(w, at, actor(other(first)));
    }, { end: true, receipt: true });
  } else if (x < SIM.completed + SIM.cancelled) {
    const outcome = first === 'customer' ? 'cancelled_by_customer' : 'cancelled_by_worker_late';
    step(later(0.5, 20), ['closed'], (w, at) => { Object.assign(b, { status: 'cancelled', outcome, closedAt: at }); closeLog(w, at, actor(first)); }, { end: true, receipt: true });
  } else {
    const done = rng.next() < 0.5;
    const admin = { actor: objectId(SIM.yearStart - DAY, 0x9000), actorRole: 'admin' };
    step(later(0.5, 20), [`work_done:${first}`], (_, at) => press(first, at));
    step(later(0.5, 10), [], (w, at) => {
      b.dispute = { type: 'completion_contested', status: 'open', openedBy: other(first), openedAt: at, decision: null, decidedAt: null };
      w.log(at, { ...actor(other(first)), ...about, action: 'dispute.opened', toState: 'open', reason: `Dispute completion_contested on booking ${code}`, details: { code, type: 'completion_contested', reasonCode: 'work_not_done' } });
    });
    step(later(5, 60), ['dispute_decided', 'closed'], (w, at) => {
      const decision = done ? 'work_done' : 'work_not_done';
      b.dispute = { ...b.dispute, status: 'decided', decision, decidedAt: at };
      Object.assign(b, done ? { status: 'completed', outcome: 'completed', completionMethod: 'admin', completedAt: at } : { status: 'cancelled', outcome: 'worker_no_show' }, { closedAt: at });
      w.log(at, { ...admin, ...about, action: 'dispute.decided', fromState: 'completion_contested', toState: decision, reason: 'Decided', details: { code, type: 'completion_contested', decision, outcome: b.outcome } });
      closeLog(w, at, admin);
    }, { end: true, receipt: true });
  }
  const closedAt = t;
  for (const photo of photos) if (!photo.deleted) step(closedAt + SIM.photoLifeDays * DAY, [`photo_expired:${photo._id}`], remove(photo, 'expired', 'system', 'time_over'), { expiry: true });
  return { number, code, customer: customer.id, worker: worker.id, closedAt, steps };
}

// crash: the second honest world. stopBefore: the code of a booking; the year stops just before the last step of this booking.
// onMoment(world): called after a quarter, a half and three quarters of the steps. bookings: a smaller year for the unit tests.
export function simulateYear({ seed, crash = false, stopBefore = null, onMoment = null, bookings = SIM.bookings }) {
  const rng = createRng(seed);
  const oldKey = seedKey(rng);
  const newKey = seedKey(rng);
  const people = makePeople(rng);
  const moments = Array.from({ length: bookings - 1 }, () => SIM.yearStart + rng.next() * SIM.bookingDays * DAY).sort((a, b) => a - b).map(Math.round);
  const plans = moments.map((at, i) => planBooking(rng, i + 1, at, people, bookings));
  const allDone = Math.max(...plans.map((p) => p.closedAt));
  const lastStart = allDone + Math.round(rng.next() * DAY) + HOUR;
  plans.push(planBooking(rng, bookings, lastStart, people, bookings));
  // nothing else is sealed after the newest booking began: a photo that expires in this time would protect it
  const steps = plans.flatMap((p) => p.steps).filter((s) => !s.expiry || s.at < lastStart).map((s, i) => ({ ...s, i })).sort((a, b) => a.at - b.at || a.i - b.i);
  const crashRng = createRng(seed ^ 0x5eed);
  const saltRng = createRng(seed ^ 0x5a17);
  const otherRng = createRng(seed ^ 0x0717);
  const dayWithoutKey = crash ? crashRng.int(SIM.recordsFromDay + 10, SIM.bookingDays) : null;

  const ledger = createLedger({ key: oldKey, salt: () => hex(saltRng, 32) });
  const { db } = ledger;
  const world = {
    seed, ledger, db, log: ledger.log, plans, receipts: [], oldKey, newKey,
    keys: keyRing({ current: newKey, retired: [oldKey.publicKeyText] }),
    people: [...people.customers, ...people.workers].map((p) => p.id), now: null, crashes: 0,
  };
  const named = new Map(); // code -> its `record.sealed` log entries: enough to check one booking while the year is made
  const dayOf = (at) => (at - SIM.yearStart) / DAY;
  const names = [...people.changes].sort((a, b) => a.at - b.at);
  const atMoments = new Set(SIM.moments.map((m) => Math.floor(steps.length * m)));

  steps.every((s, index) => {
    if (s.end && s.code === stopBefore) return false;
    const at = new Date(s.at);
    while (names.length && names[0].at <= s.at) {
      const { id, name } = names.shift();
      const person = [...people.customers, ...people.workers].find((p) => p.id === id);
      person.name = name;
      for (const [code, b] of db.bookings) {
        const p = db.people.get(code);
        if (b.customer === id) p.customerName = name;
        if (b.workerUser === id) p.workerName = name;
      }
    }
    for (let k = otherRng.int(0, SIM.otherLogMax); k > 0; k -= 1) ledger.log(at, { actor: null, actorRole: 'admin', action: otherRng.pick(OTHER_ACTIONS), targetType: 'User', targetId: otherRng.pick(world.people), details: { note: hex(otherRng, 6) } });
    const day = dayOf(s.at);
    ledger.key = day < SIM.keyChangeDay ? oldKey : newKey;
    if (dayWithoutKey !== null && Math.floor(day) === dayWithoutKey) ledger.key = null;
    s.run(world, at);
    if (day >= SIM.recordsFromDay) {
      for (const key of s.keys) {
        const stopAfter = crash && crashRng.next() < SIM.crashShare ? crashRng.pick(['nothing', 'entry', 'log']) : null;
        if (stopAfter) world.crashes += 1;
        const from = db.log.length;
        ledger.seal(s.code, key, at, { stopAfter });
        named.set(s.code, [...(named.get(s.code) ?? []), ...db.log.slice(from).filter((l) => l.action === 'record.sealed')]);
      }
    }
    world.now = new Date(s.at + HOUR);
    if (s.receipt) giveReceipts(world, s.code, indexLog(named.get(s.code) ?? []));
    if (onMoment && atMoments.has(index + 1)) onMoment(world);
    return true;
  });
  return world;
}

export const recordInput = (state, code, log) => ({
  code, booking: state.db.bookings.get(code) ?? null, people: state.db.people.get(code), entries: state.db.entries.get(code) ?? [],
  photos: (state.db.photos.get(code) ?? []).map((p) => ({ ...p, fileHash: state.db.files.get(p._id) ?? null })), log, start: state.db.start, keys: state.keys, now: state.now,
});

// Both people get a receipt of the newest sealed entry, as on the website: never over a changed record, never without a key.
function giveReceipts(world, code, log) {
  const text = receiptOf(world.ledger.key, world.db.entries.get(code), checkRecord(recordInput(world, code, log)));
  if (!text) return;
  const b = world.db.bookings.get(code);
  for (const holder of [b.customer, b.workerUser]) world.receipts.push({ holder, code, text });
}
