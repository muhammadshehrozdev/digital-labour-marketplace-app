// The guard of every script that writes to a database.
import { describe, test, expect } from 'vitest';
import { checkWriteAllowed } from '../../scripts/lib/dbGuard.js';

describe('scripts/lib/dbGuard.js', () => {
  test('local URIs are allowed; Atlas is refused unless --allow-remote', () => {
    expect(checkWriteAllowed('mongodb://127.0.0.1:27017/x', []).ok).toBe(true);
    expect(checkWriteAllowed('mongodb://localhost/x', []).ok).toBe(true);
    const atlas = 'mongodb+srv://user:secret@cluster0.abcde.mongodb.net/db';
    const refused = checkWriteAllowed(atlas, []);
    expect(refused.ok).toBe(false);
    expect(refused.message).not.toContain('secret'); // never print the password
    expect(checkWriteAllowed(atlas, ['--allow-remote']).ok).toBe(true);
  });
});
