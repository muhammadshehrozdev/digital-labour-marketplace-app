// READ-ONLY: checks every work record, every seal and the audit log in the database named by MONGO_URI (Module 8).
// Run in .\backend:   npm run records:check
//                     npm run records:check -- --checkpoint C:\path\checkpoint-2027-01-15.json     (also compares a checkpoint file)
// Exit code 0 = nothing was changed, 1 = a problem was found. A step without a seal ("incomplete") is listed, but is not a change.
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import mongoose from 'mongoose';
import { checkCheckpoint } from '../services/record/check.js';
import { sealKeys } from '../services/record/keys.js';
import { checkLog, checkMany } from '../services/record/record.js';

if (!process.env.MONGO_URI) {
  console.error('MONGO_URI is not set. Run this in the backend folder, where the .env file is.');
  process.exit(1);
}
const at = process.argv.indexOf('--checkpoint');
const path = at === -1 ? null : process.argv[at + 1];
const fail = (text) => { console.error(text); process.exitCode = 1; };

try {
  const file = path ? JSON.parse(await readFile(path, 'utf8')) : null;
  if (at !== -1 && !path) throw new Error('write the path of the checkpoint file after --checkpoint');
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000, autoIndex: false, autoCreate: false });

  const { key, ring } = sealKeys();
  if (key) console.log(`Public key ${key.keyId}: ${key.publicKeyText}   (not secret; it goes into config/sealKeys.js when the seal key is changed)`);

  const log = await checkLog();
  if (log.ok && !log.badSeals) console.log(`Audit log OK: ${log.count} entries, and every seal agrees with it.`);
  else if (log.ok) fail(`Audit log: the lines fit together, but ${log.badSeals} seal(s) do not fit it. Compare a checkpoint file.`);
  else fail(`Audit log PROBLEM at entry ${log.badSeq}: ${log.problemCode}.`);

  let after = null;
  let checked = 0;
  const states = {};
  do {
    const page = await checkMany({ after });
    checked += page.checked;
    for (const [state, n] of Object.entries(page.states)) states[state] = (states[state] ?? 0) + n;
    for (const f of page.found) {
      const line = `${f.booking}: ${f.state} (${f.problems.map((p) => [p.code, p.key, p.part].filter(Boolean).join(' ')).join('; ')})`;
      if (f.state === 'changed') fail(line);
      else console.log(line);
    }
    after = page.next;
  } while (after !== null);
  console.log(`Work records: ${checked} booking${checked === 1 ? '' : 's'} checked${checked ? ` (${Object.entries(states).map(([s, n]) => `${s} ${n}`).join(', ')})` : ''}. Entries: ${log.entries}, without a seal: ${log.unsigned}.`);

  if (file) {
    const { result } = checkCheckpoint(file, { keys: ring, log, hashAt: log.hashAt, entries: log.entries });
    if (result === 'match') console.log(`The checkpoint of ${file.at} matches: everything up to log entry ${file.seq} is as it was.`);
    else fail(result === 'problem' ? `The checkpoint of ${file.at} does NOT match: something before it was changed or is gone.` : 'This checkpoint was not made by this website (or its key is not known here).');
  }
} catch (err) {
  fail(`Could not check the records: ${err.message}`);
} finally {
  await mongoose.disconnect();
}
