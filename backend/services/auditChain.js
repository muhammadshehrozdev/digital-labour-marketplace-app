// The PURE part of the audit log (no database): how one entry is hashed and how a chain is checked. It was moved out of
// services/audit.js in Module 8, so that the work record, the scripts and the evaluation use exactly the same code.
// hash = SHA-256( prevHash + canonical JSON of this entry's content ); the first entry's prevHash is 64 zeros.
import { createHash } from 'node:crypto';

export const GENESIS_HASH = '0'.repeat(64);

// JSON with object keys sorted, so the same content always gives the same text. null and undefined both give null.
export function canonical(value) {
  if (value === null || value === undefined) return 'null';
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object') {
    if (typeof value.toHexString === 'function') return JSON.stringify(value.toHexString()); // ObjectId
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

const CONTENT_FIELDS = [
  'seq', 'actor', 'actorRole', 'action', 'targetType', 'targetId',
  'fromState', 'toState', 'reason', 'details', 'createdAt',
];

export function computeHash(entry) {
  const content = {};
  for (const field of CONTENT_FIELDS) content[field] = entry[field] ?? null;
  if (content.actor) content.actor = String(content.actor);
  return createHash('sha256').update(entry.prevHash).update(canonical(content)).digest('hex');
}

// Checks a chain one entry at a time, in the order of `seq` (so a long log never has to be in memory).
// next(entry) gives null, or what is wrong with this entry; `count` = the entries that were right.
export function createChainCheck() {
  let prevHash = GENESIS_HASH;
  let expectedSeq = 1;
  const check = {
    count: 0,
    next(entry) {
      if (entry.seq !== expectedSeq) {
        return { badSeq: entry.seq, problemCode: 'entry_missing', problem: `expected entry ${expectedSeq}, found ${entry.seq} (missing entry?)` };
      }
      if (entry.prevHash !== prevHash) {
        return { badSeq: entry.seq, problemCode: 'link_broken', problem: 'prevHash does not match the previous entry' };
      }
      if (computeHash(entry) !== entry.hash) {
        return { badSeq: entry.seq, problemCode: 'content_changed', problem: 'content was changed after it was written' };
      }
      prevHash = entry.hash;
      expectedSeq += 1;
      check.count += 1;
      return null;
    },
  };
  return check;
}
