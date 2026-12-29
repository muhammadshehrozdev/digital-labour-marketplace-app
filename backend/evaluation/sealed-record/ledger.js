// A small in-memory copy of what the website stores for Module 8: bookings, record entries, photos and the audit log. It is used
// by the simulated year (world.js) and by the unit tests of the check. Entries, seals and log hashes are made with the
// PRODUCTION functions; nothing about the format is written here.
import { GENESIS_HASH, computeHash } from '../../services/auditChain.js';
import { buildEntry } from '../../services/record/entry.js';
import { recordEvents } from '../../services/record/events.js';
import { signSeal } from '../../services/record/seal.js';

// key: the seal key or null (a day without a key); salt(): 32 hex digits
export function createLedger({ key, salt }) {
  const db = { bookings: new Map(), people: new Map(), entries: new Map(), photos: new Map(), files: new Map(), log: [], start: null }; // files: photo id -> hash of the stored bytes
  const ledger = {
    db,
    key,
    // appends one entry to the log, as services/audit.js does
    log(at, { actor = null, actorRole = 'system', action, targetType = null, targetId = null, fromState = null, toState = null, reason = null, details = null }) {
      const last = db.log.at(-1);
      const entry = { seq: (last?.seq ?? 0) + 1, actor, actorRole, action, targetType, targetId, fromState, toState, reason, details, createdAt: at, prevHash: last?.hash ?? GENESIS_HASH };
      entry.hash = computeHash(entry);
      db.log.push(entry);
      return entry;
    },
    addBooking(booking, people) {
      db.bookings.set(booking.code, booking);
      db.people.set(booking.code, people);
      db.entries.set(booking.code, []);
      db.photos.set(booking.code, []);
    },
    // the same order as services/record/record.js: entry -> log entry -> signature. stopAfter: 'nothing' | 'entry' | 'log' = a crash
    seal(code, stepKey, at, { stopAfter = null } = {}) {
      if (!db.start) {
        const started = ledger.log(at, { action: 'record.started', details: { from: at.toISOString() } });
        db.start = { from: at, seq: started.seq };
      }
      if (stopAfter === 'nothing') return null;
      const booking = db.bookings.get(code);
      const event = recordEvents(booking, db.photos.get(code), db.people.get(code)).findLast((e) => e.key === stepKey);
      if (!event) throw new Error(`no such step: ${code} ${stepKey}`);
      const list = db.entries.get(code);
      const last = list.at(-1);
      const entry = {
        ...buildEntry({ booking: code, n: (last?.n ?? 0) + 1, key: stepKey, kind: event.kind, eventAt: event.eventAt, sealedAt: at, prev: last?.entryHash ?? GENESIS_HASH, salt: salt(), content: event.content }),
        register: null, keyId: null, sig: null,
      };
      list.push(entry);
      if (stopAfter === 'entry') return entry;
      const logged = ledger.log(at, { action: 'record.sealed', targetType: 'Booking', targetId: String(booking._id), details: { code, n: entry.n, key: stepKey, entry: entry.entryHash } });
      if (stopAfter === 'log') return entry;
      entry.register = { seq: logged.seq, hash: logged.hash };
      if (ledger.key) {
        entry.keyId = ledger.key.keyId;
        entry.sig = signSeal(ledger.key, entry.entryHash, entry.register);
      }
      return entry;
    },
  };
  return ledger;
}
