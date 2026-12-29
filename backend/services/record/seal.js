// The seal of a work record (Module 8): Ed25519 signatures (RFC 8032) with node:crypto. PURE: the key comes from the caller.
//
//   seal       signs { entry hash, its place in the audit log }: the log entry's hash covers the whole log before it
//   receipt    signs the short codes of the newest sealed entry and of its log entry; the person keeps it
//   checkpoint signs the newest log entry; the team keeps the file outside the database
//
// The private key is made from SEAL_KEY (32 random bytes, base64). It is never stored, printed or sent. `keyId` = the first
// 8 hex digits of SHA-256 of the public key. After a key change the old PUBLIC key goes into config/sealKeys.js.
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { canonical } from '../auditChain.js';
import { isShortCode, isoTime, shortCode } from './entry.js';

export const SEAL_FORMAT = 'dlm-seal-1';
export const RECEIPT_FORMAT = 'dlm-receipt-1';
export const CHECKPOINT_FORMAT = 'dlm-checkpoint-1';

const PRIVATE_DER = Buffer.from('302e020100300506032b657004220420', 'hex'); // PKCS#8 header of an Ed25519 private key
const PUBLIC_DER = Buffer.from('302a300506032b6570032100', 'hex'); // SPKI header of an Ed25519 public key
const KEY_TEXT = /^[A-Za-z0-9+/]{43}=$/;

const keyIdOf = (raw) => createHash('sha256').update(raw).digest('hex').slice(0, 8);

export function sealKeyFromSeed(seedText) {
  if (typeof seedText !== 'string' || !KEY_TEXT.test(seedText)) throw new Error('the seal key must be 32 bytes in base64');
  const privateKey = createPrivateKey({ key: Buffer.concat([PRIVATE_DER, Buffer.from(seedText, 'base64')]), format: 'der', type: 'pkcs8' });
  const publicKey = createPublicKey(privateKey);
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return { keyId: keyIdOf(raw), privateKey, publicKey, publicKeyText: raw.toString('base64') };
}

// The public keys that count: the current one and the retired ones. Map: keyId -> public key.
export function keyRing({ current = null, retired = [] } = {}) {
  const ring = new Map();
  for (const text of retired) {
    const raw = Buffer.from(text, 'base64');
    ring.set(keyIdOf(raw), createPublicKey({ key: Buffer.concat([PUBLIC_DER, raw]), format: 'der', type: 'spki' }));
  }
  if (current) ring.set(current.keyId, current.publicKey);
  return ring;
}

const signValue = (key, value) => sign(null, Buffer.from(canonical(value)), key.privateKey);

// 'valid' | 'invalid' | 'unknown_key'
function stateOf(ring, { keyId, sig, encoding = 'base64' }, value) {
  if (typeof keyId !== 'string') return 'invalid';
  const publicKey = ring.get(keyId);
  if (!publicKey) return 'unknown_key';
  if (typeof sig !== 'string') return 'invalid';
  const bytes = Buffer.from(sig, encoding);
  return bytes.length === 64 && verify(null, Buffer.from(canonical(value)), publicKey, bytes) ? 'valid' : 'invalid';
}

// ---- the seal of one entry; register = { seq, hash } of its entry in the audit log ----
const sealValue = (entryHash, register) => ({ format: SEAL_FORMAT, entry: entryHash, register: { seq: register.seq, hash: register.hash } });
export const signSeal = (key, entryHash, register) => signValue(key, sealValue(entryHash, register)).toString('base64');
export function sealState(ring, { entryHash, register, keyId, sig }) {
  if (!register) return 'invalid';
  return stateOf(ring, { keyId, sig }, sealValue(entryHash, register));
}

// ---- the receipt: seven fields with a dot between them, short enough for a link ----
const receiptValue = ({ booking, n, entry, seq, log, keyId }) => ({ format: RECEIPT_FORMAT, booking, n, entry, seq, log, keyId });

export function makeReceipt(key, { booking, n, entryHash, register }) {
  const fields = { booking, n, entry: shortCode(entryHash), seq: register.seq, log: shortCode(register.hash), keyId: key.keyId };
  const sig = signValue(key, receiptValue(fields)).toString('base64url');
  return [fields.booking, fields.n, fields.entry, fields.seq, fields.log, fields.keyId, sig].join('.');
}

const WHOLE = /^[1-9]\d{0,8}$/;
// The fields of a receipt, or null when the text is not a (whole) receipt.
export function parseReceipt(text) {
  if (typeof text !== 'string' || text.length > 400) return null;
  const parts = text.trim().split('.');
  if (parts.length !== 7) return null;
  const [booking, n, entry, seq, log, keyId, sig] = parts;
  const ok = /^BK-\d{4}-\d{6,9}$/.test(booking) && WHOLE.test(n) && isShortCode(entry) && WHOLE.test(seq) && isShortCode(log) && /^[0-9a-f]{8}$/.test(keyId) && /^[A-Za-z0-9_-]{86}$/.test(sig);
  return ok ? { booking, n: Number(n), entry, seq: Number(seq), log, keyId, sig } : null;
}
export const receiptState = (ring, receipt) => (receipt ? stateOf(ring, { keyId: receipt.keyId, sig: receipt.sig, encoding: 'base64url' }, receiptValue(receipt)) : 'invalid');

// ---- the checkpoint file ----
const checkpointValue = ({ format, seq, hash, entries, at, keyId }) => ({ format, seq, hash, entries, at, keyId });

export function makeCheckpoint(key, { seq, hash, entries, at }) {
  const file = { format: CHECKPOINT_FORMAT, seq, hash, entries, at: isoTime(at), keyId: key.keyId };
  return { ...file, sig: signValue(key, checkpointValue(file)).toString('base64') };
}
export function checkpointState(ring, file) {
  if (!file || typeof file !== 'object' || file.format !== CHECKPOINT_FORMAT) return 'invalid';
  return stateOf(ring, file, checkpointValue(file));
}
