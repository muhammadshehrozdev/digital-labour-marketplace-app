// Module 9 demo data (scripts/seedModule9Demo.js, part of `npm run demo:setup`, after the Module 8 seed): only a local "_demo"
// database. Like the older one it presses the buttons of the running app, so every seal is made by the app. Everything is synthetic; a
// second run adds nothing.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { verifyAuditChain } from '../../services/audit.js';
import { checkCaseById } from '../../services/dispute/caseRecord.js';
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

describe('Module 9 demo seed', () => {
  let mongo;
  let uri;
  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    uri = `${mongo.getUri()}module9_test_demo`;
  });
  afterAll(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test('refuses any database that is not a local *_demo one, and never makes a seal or a case itself', async () => {
    const results = await Promise.all(['mongodb+srv://u:p@cluster0.example.mongodb.net/dlm_demo', 'mongodb://127.0.0.1:27017/dlm_local_preview'].map((bad) => run('scripts/seedModule9Demo.js', { DEMO_MONGO_URI: bad })));
    for (const r of results) expect([r.status, /Refusing to run/.test(r.out)]).toEqual([1, true]);
    const source = await readFile(new URL('../../scripts/seedModule9Demo.js', import.meta.url), 'utf8');
    expect(source).not.toMatch(/sealStep|sealCaseStep|signSeal|DisputeCase|CaseEntry|writeAudit/);
  });

  test('a complaint that waits for the worker, a payment case ready for the admin, a decided case; all in order; once only', async () => {
    const outputs = [];
    for (const script of ['resetDemo', 'seedModule4Demo', 'seedModule8Demo', 'seedModule9Demo', 'seedModule9Demo']) {
      const r = await run(`scripts/${script}.js`, { DEMO_MONGO_URI: uri });
      expect(r.status, `${script}: ${r.out}`).toBe(0);
      outputs.push(r.out);
    }
    expect(outputs[3]).toMatch(/Module 9 demo data added \(synthetic\)/);
    expect(outputs[3]).not.toContain(process.env.SEAL_KEY);
    expect(outputs[4]).toMatch(/already there/);

    await mongoose.connect(uri);
    const db = mongoose.connection.db;
    const user = async (email) => String((await db.collection('users').findOne({ email }))._id);
    const cases = await db.collection('disputecases').find().sort({ openedAt: 1 }).toArray();
    expect(cases.map((c) => [c.kind, c.status, Boolean(c.answer)])).toEqual([['quality', 'open', false], ['payment', 'open', true], ['damage', 'decided', true]]);
    expect(cases.every((c) => c.synthetic === true)).toBe(true);
    const [quality, payment, damage] = cases;
    expect([String(quality.workerUser), String(payment.customer)]).toEqual([await user('worker.demo@example.com'), await user('customer.demo@example.com')]);
    expect(payment.payment.amount).toBe(2500);
    expect(damage.decision.result).toBe('partly_right');
    for (const c of cases) {
      expect((await checkCaseById(c._id, { now: new Date() })).result, c.kind).toMatchObject({ state: 'sealed', problems: [] });
      expect((await checkBooking(c.bookingCode)).result, c.kind).toMatchObject({ state: 'sealed', problems: [] });
    }
    expect(await checkMany({ limit: 500 })).toMatchObject({ found: [] });
    expect(await checkLog()).toMatchObject({ ok: true, unsigned: 0 });
    expect(await verifyAuditChain()).toMatchObject({ ok: true });
    expect(await db.collection('bookings').countDocuments({ synthetic: { $ne: true } })).toBe(0);
  }, 120000);
});
