// Module 10 demo data (scripts/seedModule10Demo.js, part of `npm run demo:setup`, after the Module 9 seed): only a local "_demo"
// database. like the older ones it presses the buttons of the running app, so every seal is made by the app. Everything is synthetic; a
// second run adds nothing.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { verifyAuditChain } from '../../services/audit.js';
import { checkBooking, checkLog, checkMany } from '../../services/record/record.js';
import { checkVisitOf } from '../../services/visits/visitRecord.js';

function run(script, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script, ...(script.endsWith('resetDemo.js') ? ['--yes'] : [])], { env: { ...process.env, ...env } });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (status) => resolve({ status, out }));
    child.stdin.end('');
  });
}

describe('Module 10 demo seed', () => {
  let mongo;
  let uri;
  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    uri = `${mongo.getUri()}module10_test_demo`;
  });
  afterAll(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test('refuses any database that is not a local *_demo one, and never makes a seal, a code or an arrival itself', async () => {
    const results = await Promise.all(['mongodb+srv://u:p@cluster0.example.mongodb.net/dlm_demo', 'mongodb://127.0.0.1:27017/dlm_local_preview'].map((bad) => run('scripts/seedModule10Demo.js', { DEMO_MONGO_URI: bad })));
    for (const r of results) expect([r.status, /Refusing to run/.test(r.out)]).toEqual([1, true]);
    const source = await readFile(new URL('../../scripts/seedModule10Demo.js', import.meta.url), 'utf8');
    expect(source).not.toMatch(/sealStep|sealVisitStep|signSeal|JobVisit|VisitEntry|makeCode|writeAudit/);
  });

  test('a confirmed and finished job, an open day, a job without a code and with a report; all in order; no place anywhere; once only', async () => {
    const outputs = [];
    for (const script of ['resetDemo', 'seedModule4Demo', 'seedModule8Demo', 'seedModule9Demo', 'seedModule10Demo', 'seedModule10Demo']) {
      const r = await run(`scripts/${script}.js`, { DEMO_MONGO_URI: uri });
      expect(r.status, `${script}: ${r.out}`).toBe(0);
      outputs.push(r.out);
    }
    expect(outputs[4]).toMatch(/Module 10 demo data added \(synthetic\)/);
    expect(outputs[4]).not.toContain(process.env.SEAL_KEY);
    expect(outputs[5]).toMatch(/already there/);

    await mongoose.connect(uri);
    const db = mongoose.connection.db;
    const bookings = await db.collection('bookings').find({ description: /^\[Demo\] Module 10/ }).sort({ createdAt: 1 }).toArray();
    expect(bookings.map((b) => [b.status, Boolean(b.checkIn.provenDay)])).toEqual([['completed', true], ['accepted', true], ['accepted', false]]);
    const visits = await Promise.all(bookings.map((b) => db.collection('jobvisits').findOne({ booking: b._id })));
    expect(visits.map((v) => [v.days.length, v.days[0].arrival.proof, Boolean(v.days[0].end)])).toEqual([[1, 'customer', true], [1, 'code', false], [1, 'word', false]]);
    expect(visits.every((v) => v.synthetic === true && !v.placeSavedAt)).toBe(true);
    const reports = await db.collection('safetyreports').find().toArray();
    expect(reports.map((r) => [r.kind, r.status, r.role, r.synthetic])).toEqual([['danger', 'open', 'worker', true]]);
    for (const b of bookings) {
      expect((await checkVisitOf(b._id)).result, b.code).toMatchObject({ state: 'sealed', problems: [] });
      expect((await checkBooking(b.code)).result, b.code).toMatchObject({ state: 'sealed', problems: [] });
    }
    expect(await checkMany({ limit: 500 })).toMatchObject({ found: [] });
    expect(await checkLog()).toMatchObject({ ok: true, unsigned: 0 });
    expect(await verifyAuditChain()).toMatchObject({ ok: true });
    expect(await db.collection('bookings').countDocuments({ synthetic: { $ne: true } })).toBe(0);
  }, 120000);
});
