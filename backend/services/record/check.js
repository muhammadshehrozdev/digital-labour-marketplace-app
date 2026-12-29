// The check of a work record (Module 8). PURE: the caller loads the booking, the entries, the photos (with the hash of the stored
// bytes) and the entries of the audit log; the answer is { state, problems }.
//
//   changed     something is not what was sealed (a problem of the first group)
//   incomplete  a step has no entry, or an entry has no seal (a crash, no key, or a step written into the database by hand)
//   waiting     a step younger than one minute is still being sealed
//   sealed      every entry is right and fits the booking, the photos and the log;   none: there is no record
//
// The seal SHOWS a change, it does not stop one. This file never writes and never signs, except receiptOf: a receipt, only for
// a record that is not changed. The evaluation (evaluation/sealed-record/) runs exactly this code.
import { GENESIS_HASH, canonical, computeHash, createChainCheck } from '../auditChain.js';
import { entryHashOf, isoTime, normalizeCode, partHash, plain, recomputedHash, shortCode } from './entry.js';
import { conditionsOf, priceOf, recordEvents } from './events.js';
import { checkpointState, makeReceipt, parseReceipt, receiptState, sealState } from './seal.js';

export const INCOMPLETE_CODES = Object.freeze(['step_not_recorded', 'not_sealed']);
export const CHANGED_CODES = Object.freeze([
  'part_changed', 'entry_changed', 'link_broken', 'entry_missing', 'register_differs', 'seal_invalid', 'key_unknown', 'booking_differs', 'offer_differs',
  'photo_changed', 'photo_missing', 'photo_label', 'booking_missing',
]);
export const YOUNG_MS = 60 * 1000;
const MAX_GAPS = 20; // an entry with a wild number must not give thousands of "missing" lines

const attempt = (fn) => { try { return fn(); } catch { return null; } }; // damaged data is a wrong hash, not an error
const time = (value) => { const iso = isoTime(value); return iso === null ? null : Date.parse(iso); };
const same = (a, b) => canonical(plain(a)) === canonical(plain(b));

// ---- the log entries that matter for a record ----
// at(seq): one entry; named(code): the `record.sealed` entries of one booking; hash(seq): the hash of what the entry says now
export function indexLog(logEntries = []) {
  const bySeq = new Map();
  const byCode = new Map();
  for (const e of logEntries) {
    bySeq.set(e.seq, e);
    if (e.action !== 'record.sealed' || !e.details) continue;
    if (!byCode.has(e.details.code)) byCode.set(e.details.code, []);
    byCode.get(e.details.code).push(e);
  }
  const hashes = new Map();
  return {
    at: (seq) => bySeq.get(seq) ?? null,
    named: (code) => byCode.get(code) ?? [],
    codes: () => [...byCode.keys()],
    hash(seq) { // the hash of the content that is there now
      if (!hashes.has(seq)) hashes.set(seq, bySeq.has(seq) ? attempt(() => computeHash(bySeq.get(seq))) : null);
      return hashes.get(seq);
    },
  };
}

const STEP_PART = { offer: 'step', agreement: 'consent', payment: 'payment', work_done: 'step', dispute_decided: 'result', closed: 'result' };
const versionOf = (key, kind) => { const m = new RegExp(`^${kind}:(\\d+)$`).exec(key); return m ? Number(m[1]) : null; };
const offerVersion = (key) => versionOf(key, 'offer');
const agreementVersion = (key) => versionOf(key, 'agreement');

// Names may change, people may not. The worker ID is compared only when the caller knows it.
const personIds = (people, withWorkerId) => ({ customer: people?.customer?.id ?? null, worker: people?.worker?.id ?? null, ...(withWorkerId ? { workerId: people?.worker?.workerId ?? null } : {}) });

export function checkRecord({ code, booking, people, entries = [], photos = [], log = indexLog(), start = null, keys, now }) {
  const problems = [];
  const seen = new Set();
  const add = (problem) => {
    const mark = canonical([problem.code, problem.n, problem.key, problem.part]);
    if (seen.has(mark)) return;
    seen.add(mark);
    problems.push(Object.fromEntries(Object.entries(problem).filter(([, v]) => v !== undefined)));
  };
  const young = (value) => { const t = time(value); return t !== null && Math.abs(now.getTime() - t) < YOUNG_MS; };
  const waiting = [];
  const sealed = []; // the numbers of the entries whose seal and place in the log are right
  const brokenOf = new Map(); // entry -> its broken parts: they are named once and not compared with the booking again

  // ---- 1. the entries themselves ----
  const good = (e) => e && Number.isInteger(e.n) && e.n > 0 && typeof e.key === 'string';
  for (const e of entries) if (!good(e)) add({ code: 'entry_changed', n: null, key: null });
  const list = entries.filter(good).sort((a, b) => a.n - b.n);
  const byKey = new Map(list.map((e) => [e.key, e]));
  const named = log.named(code);
  const logKeyOf = new Map(named.map((l) => [l.details.n, l.details.key]));
  const reported = new Set(); // keys that are already named as missing
  const missing = (n, key) => { if (key !== null) reported.add(key); add({ code: 'entry_missing', n, key }); };

  let previous = null;
  let gaps = 0;
  for (const e of list) {
    const expected = (previous?.n ?? 0) + 1;
    for (let n = expected; n < e.n && gaps < MAX_GAPS; n += 1, gaps += 1) missing(n, logKeyOf.get(n) ?? null);
    if (e.n < expected || (e.n === expected && e.prev !== (previous?.entryHash ?? GENESIS_HASH))) add({ code: 'link_broken', n: e.n, key: e.key });
    previous = e;

    const parts = e.parts && typeof e.parts === 'object' ? e.parts : {};
    const content = e.content && typeof e.content === 'object' ? e.content : {};
    const broken = new Set();
    for (const part of new Set([...Object.keys(parts), ...Object.keys(content)])) {
      if (part in content && attempt(() => partHash(e.salt, part, content[part])) === parts[part]) continue;
      broken.add(part);
      add({ code: 'part_changed', n: e.n, key: e.key, part });
    }
    brokenOf.set(e, broken);
    if (attempt(() => entryHashOf(e)) !== e.entryHash) add({ code: 'entry_changed', n: e.n, key: e.key });

    // the seal and the place in the log
    const signed = e.sig !== null && e.sig !== undefined;
    const register = e.register && typeof e.register === 'object' ? e.register : null;
    const seal = signed ? attempt(() => sealState(keys, { ...e, register })) ?? 'invalid' : null;
    if (seal === 'invalid') add({ code: 'seal_invalid', n: e.n, key: e.key });
    if (seal === 'unknown_key') add({ code: 'key_unknown', n: e.n, key: e.key });
    const namesThis = (l) => l?.action === 'record.sealed' && l.details?.code === code && l.details.n === e.n && l.details.key === e.key && l.details.entry === e.entryHash;
    // every log entry about this step must name exactly this entry (a crash leaves none; an honest log never has two that differ)
    const l = register ? log.at(register.seq) : null;
    const place = !register || (l && l.hash === register.hash && log.hash(register.seq) === register.hash && namesThis(l));
    const inLog = Boolean(place) && named.every((x) => x.details.key !== e.key || namesThis(x));
    if (!inLog) add({ code: 'register_differs', n: e.n, key: e.key, ...(register ? { seq: register.seq } : {}), sealOk: seal === 'valid' });
    if (!signed) {
      if (young(e.sealedAt)) waiting.push(e.key);
      else add({ code: 'not_sealed', n: e.n, key: e.key });
    } else if (seal === 'valid' && inLog) sealed.push(e.n);
  }
  for (const l of named) if (!byKey.has(l.details.key) && !reported.has(l.details.key)) missing(l.details.n, l.details.key);

  // ---- 2. the entries against the booking, the photos and each other ----
  const before = [];
  if (!booking) {
    if (list.length || named.length) add({ code: 'booking_missing' });
  } else {
    const events = recordEvents(booking, photos.filter((p) => p && String(p.booking) === String(booking._id)), people);
    const expected = new Map();
    for (const ev of events) expected.set(ev.key, [...(expected.get(ev.key) ?? []), ev]);
    const known = { booking, people, expected, byKey, add, broken: (e) => brokenOf.get(e) };
    for (const e of list) {
      if (e.kind === 'offer' || offerVersion(e.key) !== null) compareOffer(e, known);
      else if (agreementVersion(e.key) !== null) compareAgreement(e, known);
      else if (/^photo_/.test(e.key)) comparePhoto(e, photos, known);
      else compareStep(e, known);
    }
    compareVersions(list, known);

    // ---- 3. the steps of the booking that have no entry ----
    const oldest = list.reduce((min, e) => Math.min(min, time(e.eventAt) ?? min), Infinity);
    const from = start ? time(start.from) : (list.length ? oldest : null);
    for (const ev of events) {
      if (byKey.has(ev.key) || reported.has(ev.key)) continue;
      if (isBefore(ev, { from, booking, list, oldest })) before.push(ev.key);
      else if (young(ev.eventAt)) waiting.push(ev.key);
      else add({ code: 'step_not_recorded', key: ev.key });
    }
  }
  return { ...stateOf(problems, waiting, list.length), problems, waiting, before, sealed, count: list.length };
}

const stateOf = (problems, waiting, count) => {
  if (problems.some((p) => !INCOMPLETE_CODES.includes(p.code))) return { state: 'changed' };
  if (problems.length) return { state: 'incomplete' };
  if (waiting.length) return { state: 'waiting' };
  return { state: count ? 'sealed' : 'none' };
};

// A step belongs to the time before the records only if its date, its booking and its version all say so: otherwise a false date
// would hide a step that somebody wrote into the database.
function isBefore(ev, { from, booking, list, oldest }) {
  if (from === null) return list.length === 0;
  const t = time(ev.eventAt);
  // when the booking was made: its id (which nobody can change in place) holds the second too
  const made = Math.max(time(booking.createdAt) ?? Infinity, /^[0-9a-f]{24}$/.test(String(booking._id)) ? Number.parseInt(String(booking._id).slice(0, 8), 16) * 1000 : 0);
  if (t === null || t >= from || made >= from || oldest <= t) return false;
  if (ev.version === undefined) return true;
  return !list.some((e) => {
    const offer = offerVersion(e.key);
    const agreed = agreementVersion(e.key);
    return (offer ?? agreed ?? Infinity) < ev.version || (ev.kind === 'agreement' && offer === ev.version);
  });
}

// the parts of an entry that differ from the parts of a step of the booking
const differing = (e, content, { broken }) => Object.keys(content).filter((part) => !broken(e).has(part) && !same(e.content?.[part], content[part]));

function compareStep(e, known) {
  const { expected, add } = known;
  const found = expected.get(e.key);
  const part = STEP_PART[e.kind] ?? e.kind;
  if (!found) { add({ code: 'booking_differs', n: e.n, key: e.key, part }); return; }
  for (const ev of found) {
    let { content } = ev;
    // the outcome of a closed booking may be changed later by an admin's dispute decision: that is a step of its own
    if (e.key === 'closed' && expected.has('dispute_decided') && time(expected.get('dispute_decided')[0].eventAt) > time(ev.eventAt) && e.content?.result) {
      content = { result: { ...content.result, outcome: e.content.result.outcome } };
    }
    for (const p of differing(e, content, known)) add({ code: 'booking_differs', n: e.n, key: e.key, part: p });
  }
}

function compareOffer(e, known) {
  const { booking, expected, add } = known;
  const report = (part) => add({ code: 'offer_differs', n: e.n, key: e.key, part });
  const found = expected.get(e.key);
  if (!found || found.every((ev) => ev.notInHistory)) report('step');
  else for (const ev of found) differing(e, ev.content, known).forEach(report);
  // the offer that waits now is what the other person sees and agrees to
  if (booking.terms?.version === offerVersion(e.key)) differing(e, { price: priceOf(booking.terms), conditions: conditionsOf(booking.terms) }, known).forEach(report);
}

function compareAgreement(e, known) {
  const { people, expected, byKey, add, broken } = known;
  const report = (part) => add({ code: 'booking_differs', n: e.n, key: e.key, part });
  const found = expected.get(e.key);
  if (!found) report('consent');
  else {
    const withId = people?.workerIdCode !== undefined;
    for (const ev of found) {
      const { people: persons, ...parts } = ev.content;
      differing(e, parts, known).forEach(report);
      if (!broken(e).has('people') && !same(personIds(e.content?.people, withId), personIds(persons, withId))) report('people');
    }
  }
  // somebody changed the offer in the database before the other person agreed
  const offer = byKey.get(`offer:${agreementVersion(e.key)}`);
  if (offer) {
    const parts = Object.fromEntries(['price', 'conditions'].filter((p) => !broken(offer).has(p)).map((p) => [p, offer.content?.[p]]));
    for (const part of differing(e, parts, known)) add({ code: 'offer_differs', n: e.n, key: e.key, part });
  }
}

// terms.agreed is what the website shows: it must be the newest sealed agreement (a newer one without an entry is step_not_recorded)
function compareVersions(list, known) {
  const { booking, add } = known;
  const newest = list.filter((e) => agreementVersion(e.key) !== null).sort((a, b) => agreementVersion(b.key) - agreementVersion(a.key))[0];
  if (newest) {
    const live = booking.terms?.agreed;
    const report = (part) => add({ code: 'booking_differs', n: newest.n, key: newest.key, part });
    const version = agreementVersion(newest.key);
    if (!live || !(live.version >= version)) report('consent');
    else if (live.version === version) {
      differing(newest, { price: priceOf(live), conditions: conditionsOf(live) }, known).forEach(report);
      const broken = known.broken(newest);
      if (!broken.has('when') && !same(newest.content?.when?.duration, live.duration)) report('when');
      if (!broken.has('consent') && !same(newest.content?.consent?.agreedAt, live.agreedAt)) report('consent');
    }
  }
  const offer = list.filter((e) => offerVersion(e.key) !== null).sort((a, b) => offerVersion(b.key) - offerVersion(a.key))[0];
  if (offer && !((booking.terms?.version ?? 0) >= offerVersion(offer.key))) add({ code: 'offer_differs', n: offer.n, key: offer.key, part: 'step' });
}

function comparePhoto(e, photos, known) {
  const { booking, expected, add } = known;
  const report = (code) => add({ code, n: e.n, key: e.key, part: 'photo' });
  if (known.broken(e).has('photo')) return;
  const wanted = e.content?.photo ?? {};
  const photo = photos.find((p) => p && String(p._id) === e.key.slice(e.key.indexOf(':') + 1));
  if (e.key.startsWith('photo_added:')) {
    if (!photo) { report('photo_missing'); return; }
    if (String(photo.booking) !== String(booking._id) || ['stage', 'by', 'at'].some((k) => !same(wanted[k], photo[k]))) report('photo_label');
    if (['sha256', 'width', 'height', 'size'].some((k) => !same(wanted[k], photo[k]))) report('photo_changed');
    if (photo.status === 'kept') {
      if (!photo.fileHash) report('photo_missing');
      else if (photo.fileHash !== wanted.sha256) report('photo_changed');
    }
    return;
  }
  // a removal: the photo must still be gone, for the same reason, by the same person, at the same time
  const found = expected.get(e.key);
  if (!photo) report('photo_missing');
  else if (!found || found.some((ev) => differing(e, ev.content, known).length > 0)) report('photo_label');
}

// ---- the whole log ----
// next(entry) in the order of seq; result(seals) with seals = [{ register, sealOk }] of all entries. `badSeq` is the FIRST wrong place:
// an entry that was edited, or the first seal that does not agree with a log that was rewritten with right hashes.
export function createLogCheck() {
  const chain = createChainCheck();
  const hashes = new Map();
  let wrong = null;
  let last = null;
  let count = 0;
  return {
    next(entry) {
      if (!wrong) wrong = chain.next(entry);
      hashes.set(entry.seq, entry.hash);
      last = entry;
      count += 1;
    },
    hashAt: (seq) => hashes.get(seq) ?? null,
    result(seals = []) {
      const differ = seals.filter((s) => s.sealOk && s.register && hashes.get(s.register.seq) !== s.register.hash).map((s) => s.register.seq);
      const rewritten = differ.length ? differ.reduce((a, b) => Math.min(a, b)) : null;
      const base = { count, seq: last?.seq ?? 0, hash: last?.hash ?? GENESIS_HASH };
      if (rewritten !== null && !(wrong && wrong.badSeq <= rewritten)) return { ok: false, ...base, badSeq: rewritten, problemCode: 'rewritten' };
      return wrong ? { ok: false, ...base, badSeq: wrong.badSeq, problemCode: wrong.problemCode } : { ok: true, ...base };
    },
  };
}

// The team's checkpoint file against the log of today. entries: how many record entries there are now (they are never deleted).
export function checkCheckpoint(file, { keys, log, hashAt, entries }) {
  if (checkpointState(keys, file) !== 'valid') return { result: 'not_ours' };
  const right = hashAt(file.seq) === file.hash && (log.ok || log.badSeq > file.seq) && entries >= file.entries;
  return { result: right ? 'match' : 'problem', seq: file.seq, at: file.at };
}

// The answer for one booking when the log is reported on its own: an entry whose own seal is right and that only disagrees with
// the log says something about the log, not about this booking.
export function withoutLogProblem(result) {
  const problems = result.problems.filter((p) => !(p.code === 'register_differs' && p.sealOk));
  return { ...result, problems, ...stateOf(problems, result.waiting, result.count) };
}

// ---- receipts ----
// A receipt for the newest entry whose own seal is right; null for a changed record, without a key, or without a sealed entry.
export function receiptOf(key, entries, result) {
  if (!key || !result || result.state === 'changed' || !result.sealed.length) return null;
  const n = Math.max(...result.sealed);
  const e = entries.find((x) => x.n === n);
  return makeReceipt(key, { booking: e.booking, n, entryHash: e.entryHash, register: e.register });
}

const laterThan = (entries, n) => entries.filter((e) => e.n > n).length;
const matched = (e, entries, result) => ({ result: 'match', n: e.n, kind: e.kind, eventAt: isoTime(e.eventAt), newer: laterThan(entries, e.n), incomplete: result.state === 'incomplete' });

// find(code) -> { entries, log (indexLog), result (checkRecord) } or null when there is no record of this code
export function checkReceipt(text, { keys, find }) {
  const receipt = parseReceipt(text);
  if (receiptState(keys, receipt) !== 'valid') return { result: 'not_ours' };
  const record = find(receipt.booking);
  const e = record?.entries.find((x) => x.n === receipt.n);
  if (!e || shortCode(attempt(() => recomputedHash(e)) ?? '0') !== receipt.entry) return { result: 'problem' };
  const logHash = record.log.hash(receipt.seq);
  if (!logHash || shortCode(logHash) !== receipt.log || record.result.state === 'changed') return { result: 'problem' };
  return matched(e, record.entries, record.result);
}

// Codes typed from paper have no signature: they can only say "match" or "cannot say".
export function checkTypedCode({ booking, n, code }, { find }) {
  const typed = normalizeCode(code);
  const record = typed ? find(booking) : null;
  const e = record?.entries.find((x) => x.n === n);
  if (!e || record.result.state === 'changed' || shortCode(attempt(() => recomputedHash(e)) ?? '0') !== typed) return { result: 'cannot_say' };
  return matched(e, record.entries, record.result);
}
