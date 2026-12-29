// The seal key of this server (Module 8). SEAL_KEY is optional: without it, or with a wrong value, the website works as before, the
// steps are written into the record without a signature, and the check says so openly. The key is never printed: only its state.
import { RETIRED_PUBLIC_KEYS } from '../../config/sealKeys.js';
import { keyRing, sealKeyFromSeed } from './seal.js';

const cache = new Map();

// -> { state: 'ok' | 'missing' | 'invalid', key (or null), ring (the public keys that count) }
export function sealKeys(env = process.env) {
  const text = (env.SEAL_KEY ?? '').trim();
  if (!cache.has(text)) {
    let state = text ? 'ok' : 'missing';
    let key = null;
    if (text) {
      try {
        if ([env.CNIC_ENC_KEY, env.CNIC_HASH_KEY].includes(text)) throw new Error('used for something else');
        key = sealKeyFromSeed(text);
      } catch {
        state = 'invalid';
      }
    }
    if (state !== 'ok') console.warn(`SEAL_KEY is ${state}: new steps of the work records get no seal.`);
    cache.set(text, { state, key, ring: keyRing({ current: key, retired: RETIRED_PUBLIC_KEYS.map((k) => k.publicKey) }) });
  }
  return cache.get(text);
}
