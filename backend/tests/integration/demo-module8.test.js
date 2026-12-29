// Module 8 demo data (scripts/seedModule8Demo.js, part of `npm run demo:setup`, after the Module 7 seed): only a local "_demo"
// database. The seed starts the real app on this computer and presses the same buttons (routes) as a person, so every seal is made by
// the app itself. Everything is synthetic; a second run adds nothing; the older demo data stays as it was.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { verifyAuditChain } from '../../services/audit.js';
import { checkBooking, checkLog, checkMany } from '../../services/record/record.js';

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

describe('Module 8 demo seed', () => {
  let mongo;
  let uri;
  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    uri = `${mongo.getUri()}module8_test_demo`;
  });
  afterAll(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test('refuses any database that is not a local *_demo one', async () => {
    const results = await Promise.all(['mongodb+srv://u:p@cluster0.example.mongodb.net/dlm_demo', 'mongodb://127.0.0.1:27017/dlm_local_preview'].map((bad) => run('scripts/seedModule8Demo.js', { DEMO_MONGO_URI: bad })));
    for (const r of results) expect([r.status, /Refusing to run/.test(r.out)]).toEqual([1, true]);
  });

  test('the seed never makes a seal itself: it only uses the routes of the app', async () => {
    const source = await readFile(new URL('../../scripts/seedModule8Demo.js', import.meta.url), 'utf8');
    expect(source).not.toMatch(/sealStep|signSeal|WorkRecordEntry|writeAudit/);
  });

  test('an accepted booking with "before" photos and a report, a finished one with everything and a receipt; all sealed; once only', async () => {
    const outputs = [];
    for (const script of ['resetDemo', 'seedModule4Demo', 'seedModule5Demo', 'seedModule6Demo', 'seedModule7Demo', 'seedModule8Demo', 'seedModule8Demo']) {
      const r = await run(`scripts/${script}.js`, { DEMO_MONGO_URI: uri });
      expect(r.status, `${script}: ${r.out}`).toBe(0);
      outputs.push(r.out);
    }
    expect(outputs[5]).toMatch(/Module 8 demo data added \(synthetic\)/);
    expect(outputs[5]).not.toContain(process.env.SEAL_KEY);
    expect(outputs[6]).toMatch(/already there/);

    await mongoose.connect(uri);
    const db = mongoose.connection.db;
    const user = async (email) => (await db.collection('users').findOne({ email }))._id;
    const [electrician, customer] = [await user('worker.demo@example.com'), await user('customer.demo@example.com')];
    const mine = await db.collection('bookings').find({ description: /^\[Demo\] Module 8/ }).toArray();
    const active = mine.find((b) => b.status === 'accepted');
    const done = mine.find((b) => b.status === 'completed');
    expect([mine.length, String(active.workerUser), String(done.customer)]).toEqual([2, String(electrician), String(customer)]);

    const a = await checkBooking(active.code);
    expect(a.result).toMatchObject({ state: 'sealed', problems: [] });
    expect(a.entries.map((e) => e.kind)).toEqual(['offer', 'agreement', 'photo_added', 'photo_added', 'photo_added']);
    expect(a.photos.map((p) => p.stage)).toEqual(['before', 'before', 'before']);
    expect(a.photos.filter((p) => p.report?.status === 'waiting')).toHaveLength(1);

    const d = await checkBooking(done.code);
    expect(d.result).toMatchObject({ state: 'sealed', problems: [] });
    expect(d.entries.map((e) => e.kind)).toEqual(['offer', 'offer', 'agreement', 'photo_added', 'photo_added', 'photo_added', 'work_done', 'work_done', 'closed', 'payment']);
    expect(new Set(d.photos.map((p) => p.stage))).toEqual(new Set(['before', 'after']));
    expect([done.outcome, done.paymentState]).toEqual(['completed', 'paid']);
    expect([...a.entries, ...d.entries].every((e) => e.sig && e.synthetic === true)).toBe(true);

    // nothing else changed: no booking is changed or incomplete (older demo prices are from before the records), the log verifies
    const all = await checkMany({ limit: 500 });
    expect([all.found, all.next]).toEqual([[], null]);
    expect(await checkLog()).toMatchObject({ ok: true, unsigned: 0 });
    expect(await verifyAuditChain()).toMatchObject({ ok: true });
    expect(await db.collection('bookings').countDocuments({ synthetic: { $ne: true } })).toBe(0);
    expect(await db.collection('workphotos').countDocuments({ synthetic: { $ne: true } })).toBe(0);
  }, 120000);
});
