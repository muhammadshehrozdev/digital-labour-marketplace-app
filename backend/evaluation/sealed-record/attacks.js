// The attacks. An attack never changes the honest year: it returns new states of the database.
//   power 1  edits the database, knows nothing about hashes, does not touch the log. When there are two ways (only the booking, or the
//            booking and the texts in the record), both are returned: the attack counts as found only when BOTH are found.
//   power 2  recomputes every entry and the whole log. The seals of the other bookings stay; an entry of the target whose seal does
//            not fit any more looks like an entry whose sealing stopped (no signature): the least suspicious thing without the key.
//   power 3  the same with the current key: everything that does not fit any more is signed again.
import { GENESIS_HASH, computeHash } from '../../services/auditChain.js';
import { buildEntry, plain } from '../../services/record/entry.js';
import { recordEvents } from '../../services/record/events.js';
import { makeReceipt, parseReceipt, sealKeyFromSeed, signSeal } from '../../services/record/seal.js';
import { DAY, TARGETS } from './config.js';
import { simulateYear } from './world.js';

const other = (hash) => (hash[0] === 'f' ? 'e' : 'f') + hash.slice(1);
const nextDay = (day) => new Date(Date.parse(`${day}T00:00:00.000Z`) + DAY).toISOString().slice(0, 10);
const agreementOf = (key) => key.startsWith('agreement:');

// ---- a copy of the database in which only one booking may be edited; everything else is shared with the honest year ----
export function openState(world, code) {
  const { db } = world;
  const copy = (map) => new Map(map);
  const state = { keys: world.keys, now: world.now, db: { bookings: copy(db.bookings), people: copy(db.people), entries: copy(db.entries), photos: copy(db.photos), files: copy(db.files), log: db.log, start: db.start } };
  for (const map of [state.db.bookings, state.db.people, state.db.entries, state.db.photos]) if (map.has(code)) map.set(code, structuredClone(map.get(code)));
  return state;
}

// ---- what each attack changes: in the booking and the photos, in one entry of the record, and in one entry of the website's log ----
const priceUp = (p) => { p.amount += 500; p.total = p.amount * p.quantity; };
const atVersion = (t, l, action) => l.action === action && l.details?.code === t.code && l.details.version === t.version;
const priceInEntry = (e, t) => { if ([`offer:${t.version}`, `agreement:${t.version}`].includes(e.key)) priceUp(e.content.price); };
const priceInBooking = (t) => {
  const { terms, termsHistory } = t.b;
  for (const p of [terms, terms.agreed, ...termsHistory.filter((h) => h.version === t.version).map((h) => h.snapshot)]) priceUp(p);
};
const inEveryAgreement = (change) => (e, t) => { if (agreementOf(e.key)) change(e.content, t); };
const keptPhoto = (t, stage) => t.photos.find((p) => p.status === 'kept' && p.stage === stage);
const photoEntry = (id, change) => (e) => { if (e.key === `photo_added:${id}`) change(e.content.photo); };

const VALUE_ATTACKS = {
  price: {
    part: 'price', booking: priceInBooking, entry: priceInEntry,
    log: (l, t) => (atVersion(t, l, 'terms.proposed') ? { ...l, details: { ...l.details, amount: t.b.terms.agreed.amount, total: t.b.terms.agreed.total } } : l),
  },
  day: { part: 'when', booking: (t) => { t.b.preferredDate = nextDay(t.b.preferredDate); }, entry: inEveryAgreement((c, t) => { c.when.day = t.b.preferredDate; }) },
  place: { part: 'place', booking: (t) => { t.b.area = 'Another area'; }, entry: inEveryAgreement((c, t) => { c.place.area = t.b.area; }) },
  work: { part: 'work', booking: (t) => { t.b.description = 'Another work'; }, entry: inEveryAgreement((c, t) => { c.work.description = t.b.description; }) },
  person: {
    part: 'people',
    booking: (t) => { t.before = t.b.customer; t.b.customer = t.world.people.find((id) => id !== t.b.customer); t.people.customerName = 'Another person'; },
    entry: inEveryAgreement((c, t) => { c.people.customer = { id: t.b.customer, name: t.people.customerName }; }),
    log: (l, t) => (l.targetId === t.b._id && l.actor === t.before ? { ...l, actor: t.b.customer } : l),
  },
  date: { // the middle between the offer and the real agreement
    part: 'consent',
    booking: (t) => {
      const of = (action) => t.b.termsHistory.find((h) => h.version === t.version && h.action === action);
      t.moment = new Date(Math.round((of('proposed').at.getTime() + of('agreed').at.getTime()) / 2));
      of('agreed').at = t.moment;
      t.b.terms.agreed.agreedAt = t.moment;
    },
    entry: (e, t) => { if (e.key === `agreement:${t.version}`) { e.content.consent.agreedAt = t.moment.toISOString(); e.eventAt = t.moment.toISOString(); } },
    log: (l, t) => (atVersion(t, l, 'terms.agreed') ? { ...l, createdAt: t.moment } : l),
  },
  photo_replaced: {
    photos: (t) => [keptPhoto(t, 'before')._id],
    booking: (t) => { const p = keptPhoto(t, 'before'); t.photo = p; t.files.set(p._id, other(p.sha256)); },
    both: (t) => { t.photo.sha256 = other(t.photo.sha256); }, // the facts of the photo, too
    entry: (e, t) => photoEntry(t.photo._id, (p) => { p.sha256 = t.photo.sha256; })(e),
  },
  photo_swapped: {
    photos: (t) => [keptPhoto(t, 'before')._id, keptPhoto(t, 'after')._id],
    booking: (t) => { t.pair = [keptPhoto(t, 'before'), keptPhoto(t, 'after')]; t.pair[0].stage = 'after'; t.pair[1].stage = 'before'; },
    entry: (e, t) => { for (const photo of t.pair) photoEntry(photo._id, (p) => { p.stage = photo.stage; })(e); },
  },
};

// Things that are taken away or added. drop: the keys of entries that go; dropLog: entries of the website's log that go.
const OTHER_ATTACKS = {
  photo_deleted: (t) => {
    const p = keptPhoto(t, 'before');
    t.photos.splice(t.photos.indexOf(p), 1);
    t.files.delete(p._id);
    return { drop: [`photo_added:${p._id}`] };
  },
  // the second "Work done" is made in the same moment as the completion: it goes too, or the booking would contradict itself
  newest_deleted: (t) => {
    const last = t.b.customerConfirmedAt > t.b.workerConfirmedAt ? 'customer' : 'worker';
    Object.assign(t.b, { status: 'accepted', outcome: null, closedAt: null, completedAt: null, completionMethod: null, [`${last}ConfirmedAt`]: null });
    return { drop: ['closed', `work_done:${last}`], dropLog: (l) => l.action === 'booking.completed' && l.details.code === t.code };
  },
  record_deleted: (t) => {
    const { bookings, people, entries, photos } = t.state.db;
    for (const p of t.photos) t.files.delete(p._id);
    for (const map of [bookings, people, entries, photos]) map.delete(t.code);
    return { all: true, dropLog: (l) => l.targetId === t.b._id };
  },
  invented_version: (t) => {
    const { b } = t;
    const terms = { ...structuredClone(b.terms.agreed), amount: 200, total: 200 * b.terms.agreed.quantity };
    delete terms.version;
    delete terms.agreedAt;
    const version = b.terms.version + 1;
    const [offeredAt, agreedAt] = [2, 1].map((minutes) => new Date(t.world.now.getTime() - minutes * 10 * 60000));
    b.terms = { ...terms, status: 'agreed', version, proposedBy: 'customer', proposedAt: offeredAt, agreed: { ...terms, version, agreedAt } };
    b.termsHistory.push({ version, by: 'customer', action: 'proposed', at: offeredAt, snapshot: { ...terms } }, { version, by: 'worker', action: 'agreed', at: agreedAt, snapshot: { ...terms } });
    const about = { targetType: 'Booking', targetId: b._id, fromState: null, details: { code: t.code, version } };
    return {
      add: [
        { key: `offer:${version}`, at: offeredAt, log: { ...about, actor: b.customer, actorRole: 'customer', action: 'terms.proposed', toState: 'proposed', reason: `Price terms version ${version} proposed on ${t.code}`, details: { ...about.details, amount: terms.amount, unit: terms.unit, total: terms.total } } },
        { key: `agreement:${version}`, at: agreedAt, log: { ...about, actor: b.workerUser, actorRole: 'worker', action: 'terms.agreed', fromState: 'proposed', toState: 'agreed', reason: `Price terms version ${version} agreed on ${t.code}` } },
      ],
    };
  },
};

export const PARTS = Object.freeze(Object.fromEntries(Object.entries(VALUE_ATTACKS).map(([name, a]) => [name, a.part ?? 'photo']).concat([['record_only', 'price']])));
export const ATTACKS = Object.freeze([
  ...[...Object.keys(VALUE_ATTACKS), ...Object.keys(OTHER_ATTACKS)].flatMap((name) => [1, 2, 3].map((power) => ({ name, power }))),
  { name: 'record_only', power: 1 }, { name: 'seal_copied', power: 1 },
  { name: 'old_copy', power: 2 }, { name: 'old_copy', power: 3 },
]);

function target(world, code) {
  const state = openState(world, code);
  const b = state.db.bookings.get(code);
  return { world, state, code, b, people: state.db.people.get(code), entries: state.db.entries.get(code), photos: state.db.photos.get(code), files: state.db.files, version: b.terms.agreed?.version ?? null };
}
const eventOf = (t, key) => recordEvents(t.b, t.photos, t.people).find((e) => e.key === key);
const addedEntry = (t, { key, at }, n, prev, salt) => {
  const event = eventOf(t, key);
  return buildEntry({ booking: t.code, n, key, kind: event.kind, eventAt: event.eventAt, sealedAt: at, prev, salt, content: event.content });
};
const saltFor = (t, n) => computeHash({ seq: n, action: t.code, createdAt: null, prevHash: GENESIS_HASH }).slice(0, 32);

// ---- power 2 and 3: everything is computed again so that booking, record and log fit together ----
function rebuild(t, { edit = null, drop = [], add = [], editLog = (l) => l, dropLog = () => false, all = false }, key) {
  const { state, world } = t;
  const { db } = state;
  const list = [];
  for (const old of all ? [] : t.entries) {
    if (drop.includes(old.key)) continue;
    const e = edit ? structuredClone(old) : old;
    if (edit) edit(e, t);
    const next = { ...e, ...buildEntry({ ...e, n: list.length + 1, prev: list.at(-1)?.entryHash ?? GENESIS_HASH }) };
    list.push(next.entryHash === old.entryHash ? old : { ...next, changed: true });
  }
  const byKey = new Map(list.map((e) => [e.key, e]));

  const log = [];
  const moved = new Map(); // old number in the log -> the new entry
  let changed = false;
  const append = (l) => { const x = { ...l, seq: log.length + 1, prevHash: log.at(-1)?.hash ?? GENESIS_HASH }; x.hash = computeHash(x); log.push(x); return x; };
  for (const old of db.log) {
    let l = old;
    if (old.action === 'record.sealed' && old.details.code === t.code) {
      const e = byKey.get(old.details.key);
      if (!e) { changed = true; continue; }
      if (e.changed) l = { ...old, details: { code: t.code, n: e.n, key: e.key, entry: e.entryHash } };
    } else if (dropLog(old)) { changed = true; continue; } else l = editLog(old, t);
    if (l !== old) changed = true;
    if (changed) moved.set(old.seq, append(l));
    else log.push(old);
  }
  const place = (l) => ({ seq: l.seq, hash: l.hash });
  const signed = (e, register) => ({ ...e, register, keyId: key?.keyId ?? null, sig: key ? signSeal(key, e.entryHash, register) : null });
  // an entry of this booking that is new, or whose place in the log is new: its old seal does not fit any more
  for (const { changed: isNew, ...e } of list) if (isNew || moved.has(e.register.seq)) byKey.set(e.key, signed(e, place(moved.get(e.register.seq))));
  const mine = list.map((e) => byKey.get(e.key));
  for (const step of add) {
    append({ ...step.log, createdAt: step.at });
    const e = addedEntry(t, step, mine.length + 1, mine.at(-1)?.entryHash ?? GENESIS_HASH, saltFor(t, mine.length + 1));
    const l = append({ actor: null, actorRole: 'system', action: 'record.sealed', targetType: 'Booking', targetId: t.b._id, fromState: null, toState: null, reason: null, details: { code: t.code, n: e.n, key: e.key, entry: e.entryHash }, createdAt: step.at });
    mine.push(signed(e, place(l)));
  }
  db.log = log;
  if (!all) db.entries.set(t.code, mine);
  if (key) { // power 3: the seals of the other entries that the new log made wrong
    for (const [code, entries] of db.entries) {
      if (entries.some((e) => e.register && moved.has(e.register.seq) && log[e.register.seq - 1]?.hash !== e.register.hash && !mine.includes(e))) {
        db.entries.set(code, entries.map((e) => (mine.includes(e) || !e.register || !moved.has(e.register.seq) ? e : signed(e, place(moved.get(e.register.seq))))));
      }
    }
  }
  return state;
}

// The state (or the two ways) of the database after one attack.
export function attack(world, name, power, code, { oldWorld = null } = {}) {
  if (name === 'old_copy') return [{ ...openState(oldWorld ?? simulateYear({ seed: world.seed, stopBefore: code, bookings: world.plans.length }), null), now: world.now }];
  const key = power === 3 ? world.newKey : null;
  const value = VALUE_ATTACKS[name];
  if (power >= 2) {
    const t = target(world, code);
    if (!value) return [rebuild(t, OTHER_ATTACKS[name](t), key)];
    value.booking(t);
    value.both?.(t);
    return [rebuild(t, { edit: value.entry, editLog: value.log }, key)];
  }
  const editEntries = (t, change) => { t.entries.forEach((e) => change(e, t)); return t.state; };
  if (name === 'record_only') return [editEntries(target(world, code), priceInEntry)];
  if (name === 'seal_copied') {
    const t = target(world, code);
    priceInBooking(t);
    editEntries(t, priceInEntry);
    const donor = [...world.db.entries].find(([c, list]) => c !== code && list.some((e) => agreementOf(e.key) && e.sig))[1].find((e) => agreementOf(e.key) && e.sig);
    Object.assign(t.entries.find((e) => e.key === `agreement:${t.version}`), { register: { ...donor.register }, keyId: donor.keyId, sig: donor.sig });
    return [t.state];
  }
  if (value) {
    const one = target(world, code);
    value.booking(one);
    const two = target(world, code);
    value.booking(two);
    value.both?.(two);
    return [one.state, editEntries(two, value.entry)];
  }
  const t = target(world, code);
  const { drop = [], add = [] } = OTHER_ATTACKS[name](t);
  if (!add.length) {
    if (t.state.db.entries.has(code)) t.state.db.entries.set(code, t.entries.filter((e) => !drop.includes(e.key)));
    return [t.state];
  }
  const written = target(world, code);
  OTHER_ATTACKS[name](written);
  const last = written.entries.at(-1);
  add.forEach((step, i) => { // copies the seal and the hashes of the newest entry, because it cannot compute them
    const { content, kind, eventAt } = plain(addedEntry(written, step, 1, GENESIS_HASH, last.salt));
    written.entries.push({ ...structuredClone(last), n: last.n + 1 + i, key: step.key, kind, eventAt, content });
  });
  return [t.state, written.state];
}

export const keptPhotosOf = (world, name, code) => VALUE_ATTACKS[name]?.photos?.({ photos: world.db.photos.get(code) }) ?? [];

// ---- the two targets ----
export function targetsOf(world) {
  const good = world.plans.filter(({ number, code }) => {
    const b = world.db.bookings.get(code);
    const photos = world.db.photos.get(code);
    return number <= world.plans.length - TARGETS.middleLater && b.terms.agreed && b.completionMethod === 'both' && world.db.entries.get(code).at(-1)?.key === 'closed'
      && world.db.entries.get(code).some((e) => e.key === `agreement:${b.terms.agreed.version}`) && ['before', 'after'].every((stage) => keptPhoto({ photos }, stage));
  });
  const near = world.plans.length * TARGETS.middleNear;
  const middle = good.sort((a, b) => Math.abs(a.number - near) - Math.abs(b.number - near) || a.number - b.number)[0];
  return { middle: middle.code, newest: world.plans.at(-1).code };
}

// ---- receipts that somebody without the database makes up: another key, one changed code, a random signature ----
export function inventedReceipts(world, rng) {
  const stranger = sealKeyFromSeed(Buffer.from(Array.from({ length: 32 }, () => rng.int(0, 255))).toString('base64'));
  const real = world.receipts[rng.int(0, world.receipts.length - 1)].text;
  const r = parseReceipt(real);
  const e = world.db.entries.get(r.booking)[r.n - 1];
  const parts = real.split('.');
  const change = (i, text) => parts.map((p, j) => (j === i ? text : p)).join('.');
  const nextSymbol = (code) => (code[0] === '7' ? '6' : '7') + code.slice(1);
  return [
    makeReceipt(stranger, { booking: r.booking, n: r.n, entryHash: e.entryHash, register: e.register }),
    change(5, r.keyId).split('.').slice(0, 6).concat(makeReceipt(stranger, { booking: r.booking, n: r.n, entryHash: e.entryHash, register: e.register }).split('.')[6]).join('.'),
    change(2, nextSymbol(parts[2])), change(4, nextSymbol(parts[4])),
    change(6, Buffer.from(Array.from({ length: 64 }, () => rng.int(0, 255))).toString('base64url')),
  ];
}
