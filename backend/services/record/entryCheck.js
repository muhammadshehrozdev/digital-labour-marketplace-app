// The check of a small sealed record beside the work record: the cases (Module 9) and the arrivals (Module 10) both use it. PURE.
//   checkEntries    the entries themselves: numbers, links, content, seal, place in the audit log
//   compareEntries  the entries against the steps that the document shows now
// Module 8's own check (check.js) is frozen and knows more (receipts, the start of the records, photos); it is not used here.
import { GENESIS_HASH, canonical, computeHash } from '../auditChain.js';
import { entryHashOf, isoTime, partHash, plain } from './entry.js';
import { sealState } from './seal.js';

export const ENTRY_CHANGED_CODES = Object.freeze(['part_changed', 'entry_changed', 'link_broken', 'entry_missing', 'register_differs', 'seal_invalid', 'key_unknown']);
export const ENTRY_INCOMPLETE_CODES = Object.freeze(['step_not_recorded', 'not_sealed']);
const YOUNG_MS = 60 * 1000; // a step younger than this is perhaps still being sealed

const attempt = (fn) => { try { return fn(); } catch { return null; } }; // damaged data is a wrong hash, not an error
export const same = (a, b) => attempt(() => canonical(plain(a)) === canonical(plain(b))) === true;
const object = (v) => (v && typeof v === 'object' ? v : {});
export const isYoung = (value, now) => Math.abs(now.getTime() - new Date(value ?? NaN).getTime()) < YOUNG_MS;

// code: what the entries carry in `booking`; action: the name of their lines in the audit log. Both functions add to `problems` and `waiting`.
export function checkEntries({ code, action, entries, log, keys, now, problems, waiting }) {
  const add = (what, more = {}) => problems.push({ code: what, ...more });
  const lines = new Map(log.map((l) => [l.seq, l]));
  const named = log.filter((l) => l.action === action && l.details?.code === code);
  const list = [...entries].sort((a, b) => a.n - b.n);
  let previous = null;
  for (const e of list) {
    const expected = (previous?.n ?? 0) + 1;
    for (let n = expected; n < e.n && n < expected + 20; n += 1) add('entry_missing', { n });
    if (e.n < expected || (e.n === expected && e.prev !== (previous?.entryHash ?? GENESIS_HASH))) add('link_broken', { n: e.n, key: e.key });
    previous = e;
    const [parts, content] = [object(e.parts), object(e.content)];
    for (const part of new Set([...Object.keys(parts), ...Object.keys(content)])) if (!(part in content) || attempt(() => partHash(e.salt, part, content[part])) !== parts[part]) add('part_changed', { n: e.n, key: e.key, part });
    if (attempt(() => entryHashOf(e)) !== e.entryHash) add('entry_changed', { n: e.n, key: e.key });
    if (!e.sig) {
      if (isYoung(e.sealedAt, now)) waiting.push(e.key);
      else add('not_sealed', { n: e.n, key: e.key });
    } else {
      const seal = attempt(() => sealState(keys, e)) ?? 'invalid';
      if (seal === 'invalid') add('seal_invalid', { n: e.n, key: e.key });
      if (seal === 'unknown_key') add('key_unknown', { n: e.n, key: e.key });
    }
    const names = (l) => l.details.n === e.n && l.details.key === e.key && l.details.entry === e.entryHash;
    const line = e.register ? lines.get(e.register.seq) : null;
    const placed = !e.register || (line?.action === action && line.details?.code === code && line.hash === e.register.hash && attempt(() => computeHash(line)) === line.hash && names(line));
    if (!placed || named.some((l) => l.details.key === e.key && !names(l))) add('register_differs', { n: e.n, key: e.key });
  }
  const have = new Set(list.map((e) => e.key));
  for (const l of named) if (!have.has(l.details.key) && l.details.n > (previous?.n ?? 0)) add('entry_missing', { n: l.details.n, key: l.details.key });
  return list;
}

// steps: [{ key, eventAt, content }]; differs: the code of a step that is not what was sealed
export function compareEntries({ list, steps, differs, now, problems, waiting }) {
  const events = new Map(steps.map((ev) => [ev.key, ev]));
  for (const e of list) {
    const ev = events.get(e.key);
    if (!ev) { problems.push({ code: differs, n: e.n, key: e.key, part: 'step' }); continue; }
    if (isoTime(ev.eventAt) !== isoTime(e.eventAt)) problems.push({ code: differs, n: e.n, key: e.key, part: 'time' });
    for (const [part, value] of Object.entries(ev.content)) if (!same(value, object(e.content)[part])) problems.push({ code: differs, n: e.n, key: e.key, part });
  }
  const have = new Set(list.map((e) => e.key));
  const gone = new Set(problems.filter((p) => p.code === 'entry_missing').map((p) => p.key));
  for (const ev of events.values()) if (!have.has(ev.key) && !gone.has(ev.key)) {
    if (isYoung(ev.eventAt, now)) waiting.push(ev.key);
    else problems.push({ code: 'step_not_recorded', key: ev.key });
  }
}
