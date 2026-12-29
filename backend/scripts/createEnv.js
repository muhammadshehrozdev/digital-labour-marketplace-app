// Creates backend/.env from backend/.env.example and fills in four random secrets. LOCAL USE ONLY.
// An existing .env is never changed, and no secret is printed.
//
// Run in ./backend:  npm run setup:env
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(backend, '.env');

if (existsSync(target)) {
  console.log('backend/.env already exists. Nothing was changed.');
} else {
  let text = readFileSync(path.join(backend, '.env.example'), 'utf8');
  for (const key of ['JWT_SECRET', 'CNIC_ENC_KEY', 'CNIC_HASH_KEY', 'SEAL_KEY']) {
    text = text.replace(new RegExp(`^${key}=.*$`, 'm'), () => `${key}=${randomBytes(32).toString('base64')}`);
  }
  writeFileSync(target, text, { flag: 'wx' });
  console.log('Created backend/.env with new random secrets.');
}
