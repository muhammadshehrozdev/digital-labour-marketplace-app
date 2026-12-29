// Module 7 demo data (scripts/seedModule7Demo.js, part of `npm run demo:setup`, after the Module 6 seed): only a local
// "_demo" database; the open demo job then shows every case of "Best match": checked proof, finished work, a nearby worker, a
// Busy worker, a worker without the exact skill, and a new worker at place 5. Everything synthetic; a second run adds nothing.
import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { matchWorkers } from '../../services/matching/matchWorkers.js';
import { verifyAuditChain } from '../../services/audit.js';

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

describe('Module 7 demo seed', () => {
  let mongo;
  let uri;
  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    uri = `${mongo.getUri()}module7_test_demo`;
  });
  afterAll(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  test('refuses any database that is not a local *_demo one', async () => {
    const results = await Promise.all(['mongodb+srv://u:p@cluster0.example.mongodb.net/dlm_demo', 'mongodb://127.0.0.1:27017/dlm_local_preview'].map((bad) => run('scripts/seedModule7Demo.js', { DEMO_MONGO_URI: bad })));
    for (const r of results) expect([r.status, /Refusing to run/.test(r.out)]).toEqual([1, true]);
  });

  test('the open demo job shows every case, the reasons are real, everything is synthetic, once only', async () => {
    const outputs = [];
    for (const script of ['resetDemo', 'seedModule4Demo', 'seedModule5Demo', 'seedModule6Demo', 'seedModule7Demo', 'seedModule7Demo']) {
      const r = await run(`scripts/${script}.js`, { DEMO_MONGO_URI: uri });
      expect(r.status, `${script}: ${r.out}`).toBe(0);
      outputs.push(r.out);
    }
    expect(outputs[4]).toMatch(/Module 7 demo data added \(synthetic\)/);
    expect(outputs[5]).toMatch(/already there/);

    await mongoose.connect(uri);
    const db = mongoose.connection.db;
    const job = await db.collection('jobrequests').findOne({ category: 'electrical_solar', status: 'open', activeBooking: null });
    const { workers, matching } = await matchWorkers(job);
    const by = (part) => workers.find((w) => w.user.name.includes(part));
    const has = (w, list, code) => w.match[list].some((p) => p.code === code);

    expect(workers.every((w) => /\(synthetic\)$/.test(w.user.name))).toBe(true);
    expect(matching.newWorkerPlace).toBe(true);
    expect(workers[4].match).toMatchObject({ place: 5, newWorkerPlace: true });
    expect(workers[4].user.name).toMatch(/^Demo New Electrician/);
    // finished work: always in "See all points", and as a reason on Demo Electrician Reviews (a card shows only the
    // three strongest points after the skills and the city)
    const historyOf = (w) => w.match.factors.find((f) => f.key === 'history').fact.code;
    expect(workers.slice(0, 4).map(historyOf)).toEqual(Array(4).fill('history_skill'));
    expect(has(by('Reviews'), 'reasons', 'history_skill')).toBe(true);
    expect(by('Reviews').match.place).toBeLessThanOrEqual(6);
    expect(has(by('Proof'), 'reasons', 'evidence')).toBe(true);
    expect(by('Rawalpindi')).toMatchObject({ sameCity: false });
    expect(has(by('Rawalpindi'), 'reasons', 'nearby_city')).toBe(true);
    expect(has(by('Busy'), 'goodToKnow', 'busy')).toBe(true);
    expect(by('Solar').match.group).toBe(2);

    // the proof is real demo proof: photos through the app's own pipeline, approved, and the audit log still verifies
    const proofs = await db.collection('evidences').find().toArray();
    expect(proofs.length).toBeGreaterThanOrEqual(3);
    expect(proofs.every((p) => p.status === 'approved' && /\[Demo\]/.test(p.title) && p.reviewedBy && p.contentType === 'image/webp')).toBe(true);
    expect(await db.collection('evidencefiles').countDocuments()).toBe(proofs.length);
    expect(await verifyAuditChain()).toMatchObject({ ok: true });
    // the seed never makes an open booking, so the demo customer's booking rules stay as they were
    expect(await db.collection('bookings').countDocuments({ synthetic: { $ne: true } })).toBe(0);
  }, 120000);
});
