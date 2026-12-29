// SEAL_KEY is optional: missing, wrong, with spaces, or the same as another key. The server always starts and never prints a key.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { loadEnv } from '../../config/env.js';
import { sealKeys } from '../../services/record/keys.js';

const good = randomBytes(32).toString('base64');
const other = { CNIC_ENC_KEY: randomBytes(32).toString('base64'), CNIC_HASH_KEY: randomBytes(32).toString('base64') };
afterEach(() => vi.restoreAllMocks());

describe('SEAL_KEY', () => {
  test('ok, also with spaces and a line break around it', () => {
    const a = sealKeys({ ...other, SEAL_KEY: good });
    expect(a).toMatchObject({ state: 'ok', key: { keyId: expect.stringMatching(/^[0-9a-f]{8}$/) } });
    expect(sealKeys({ ...other, SEAL_KEY: `  ${good}\r\n` }).key.keyId).toBe(a.key.keyId);
    expect(a.ring.has(a.key.keyId)).toBe(true);
  });
  test('missing or invalid: no key, one warning without the value', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(sealKeys({ ...other, SEAL_KEY: undefined })).toMatchObject({ state: 'missing', key: null });
    for (const bad of ['abc-not-a-key', randomBytes(31).toString('base64'), other.CNIC_ENC_KEY, other.CNIC_HASH_KEY]) {
      expect(sealKeys({ ...other, SEAL_KEY: bad }), bad).toMatchObject({ state: 'invalid', key: null });
      expect(warn.mock.calls.flat().join(' ')).not.toContain(bad);
    }
    const lines = warn.mock.calls.length;
    sealKeys({ ...other, SEAL_KEY: 'abc-not-a-key' });
    expect(warn.mock.calls.length).toBe(lines); // once per value, not at every step
  });
  test('the server starts without it and with a wrong one', () => {
    const env = { ...other, MONGO_URI: 'mongodb://127.0.0.1:27017/x', JWT_SECRET: 'x'.repeat(32), CLIENT_ORIGIN: 'http://127.0.0.1:5173' };
    expect(() => loadEnv(env)).not.toThrow();
    expect(() => loadEnv({ ...env, SEAL_KEY: 'wrong' })).not.toThrow();
  });
});
