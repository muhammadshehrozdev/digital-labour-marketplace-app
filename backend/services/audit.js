// Writes and checks the hash-chained audit log.
// hash = SHA-256( prevHash + canonical JSON of this entry's content )
// The first entry's prevHash is 64 zeros. Changing, inserting or deleting any entry
// breaks the chain from that point, and verifyAuditChain() reports where.
// The hashing and the check of a chain are pure and live in auditChain.js.
import AuditLog from '../models/AuditLog.js';
import { GENESIS_HASH, computeHash, createChainCheck } from './auditChain.js';

export { GENESIS_HASH, computeHash };

// Appends one entry.
// - Inside one server process, writes wait in a queue, one after another.
// - Across several server instances (Vercel), two writers cannot both take the same seq
//   (unique index): the loser waits a few random milliseconds and retries on the new last entry.
let queue = Promise.resolve();

export function writeAudit(entry) {
  const run = queue.then(() => appendEntry(entry));
  queue = run.catch(() => {}); // one failed write must not block the next ones
  return run;
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function appendEntry({
  actor = null, actorRole = 'system', action, targetType = null, targetId = null,
  fromState = null, toState = null, reason = null, details = null,
}) {
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const last = await AuditLog.findOne().sort({ seq: -1 }).select('seq hash').lean();
    const entry = {
      seq: (last?.seq ?? 0) + 1,
      actor: actor ? String(actor) : null,
      actorRole,
      action,
      targetType,
      targetId: targetId === null ? null : String(targetId),
      fromState,
      toState,
      reason,
      details,
      createdAt: new Date(),
      prevHash: last?.hash ?? GENESIS_HASH,
    };
    entry.hash = computeHash(entry);
    try {
      return await AuditLog.create(entry);
    } catch (err) {
      if (err.code !== 11000) throw err;
      await pause(5 + Math.floor(Math.random() * 20));
    }
  }
  throw new Error('Could not write the audit log entry (too many concurrent writers)');
}

// Reads the whole chain in order and checks every link.
export async function verifyAuditChain() {
  const check = createChainCheck();
  for await (const entry of AuditLog.find().sort({ seq: 1 }).lean().cursor()) {
    const wrong = check.next(entry);
    if (wrong) return { ok: false, count: check.count, ...wrong };
  }
  return { ok: true, count: check.count };
}
