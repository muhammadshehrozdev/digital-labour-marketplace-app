// LOCAL DEMO ONLY: adds three SYNTHETIC cases (Module 9), so that every part of "Report a problem" can be seen:
//   1. customer02.demo reports bad work of worker.demo: it waits for the worker's answer
//   2. a payment that ac.demo marked as not right (customer.demo): both people have spoken, an admin can decide
//   3. a decided case about something that was damaged (customer.demo and ac.demo)
// (customer.demo already has an open request at worker.demo from the older demo data, and two people can have only one open booking.)
// Part of `npm run demo:setup`, after the Module 8 seed.
//
// Nothing about a case is written here. Like seedModule8Demo.js it starts the real app on a free port of this computer and sends the
// same requests as the website. Every sentence is synthetic and begins with "[Demo]".
//
// Safety: only a local mongodb:// database whose name ends in "_demo" (the same guard as resetDemo.js).
//
// Run in ./backend (MongoDB running):  npm run demo:module9
import { randomUUID } from 'node:crypto';
import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import { checkDemoUri, DEFAULT_DEMO_URI, DEMO_ADMIN } from './resetDemo.js';
import { checkWriteAllowed } from './lib/dbGuard.js';
import { DEMO_PASSWORD } from './seedModule4Demo.js';
import { PRICE, request } from './seedModule8Demo.js';
import { pktDate } from '../services/booking/schedule.js';

const MARK = '[Demo] Module 9';
const claim = (kind, amount = null) => ({ kind, amount });

function main() {
  const uri = process.env.DEMO_MONGO_URI || DEFAULT_DEMO_URI;
  const problem = checkDemoUri(uri);
  if (problem) throw new Error(`Refusing to run: ${problem}.`);
  const allowed = checkWriteAllowed(uri, []);
  if (!allowed.ok) throw new Error(allowed.message);
  return seed(uri);
}

// The website's own requests, for one logged-in person. press() is the same as in the Module 8 seed (the answer is the booking).
export async function person(base, email, password = DEMO_PASSWORD) {
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  if (!res.ok) throw new Error(`${email} could not log in (${res.status}): run the demo reset and the older demo seeds first.`);
  const Cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const call = async (method, url, body) => {
    const answer = await fetch(`${base}/api${url}`, { method, headers: { Cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await answer.json();
    if (!answer.ok) throw new Error(`${url}: ${answer.status} ${data.code}`);
    return data;
  };
  return { call, press: async (url, body = {}) => (await call('POST', `/bookings${url}`, body)).booking };
}

// A finished job with an agreed price.
async function finished(customer, worker, workerEmail, skillId, amount, text) {
  const b = await request(customer, workerEmail, skillId, { preferredDate: pktDate(new Date()), timeSlot: 'any', area: 'G-9 Markaz', description: `${MARK}: ${text}` });
  await customer.press(`/${b._id}/terms`, { ...PRICE, amount, baseVersion: 0 });
  await worker.press(`/${b._id}/accept`);
  await worker.press(`/${b._id}/terms/agree`, { version: 1 });
  await worker.press(`/${b._id}/check-in`, { clientId: randomUUID(), noCode: 'other' }); // Module 10: an arrival comes before his "Work done"
  await worker.press(`/${b._id}/confirm-done`);
  await customer.press(`/${b._id}/confirm-done`);
  return b;
}

async function waitingForTheWorker(customer, worker) {
  const b = await finished(customer, worker, 'worker.demo@example.com', 'elec_wiring', 3000, 'new wiring in the kitchen.');
  const { case: c } = await customer.call('POST', `/bookings/${b._id}/cases`, {
    kind: 'quality', card: 'bad_quality', text: '[Demo] Two switches do not work and one wire is still open.', claims: [claim('bad_quality'), claim('not_finished')],
  });
  return c.code;
}

async function readyForTheAdmin(customer, worker) {
  const b = await finished(customer, worker, 'ac.demo@example.com', 'ac_gas', 2500, 'the AC needs gas.');
  const paid = await customer.press(`/${b._id}/payments`, { kind: 'final', amount: 2500, method: 'cash', paidOn: pktDate(new Date()) });
  const paymentId = paid.payments.at(-1)._id;
  await worker.press(`/${b._id}/payments/${paymentId}/dispute`, { reason: 'not_received' });
  const { case: c } = await customer.call('POST', `/bookings/${b._id}/cases`, { kind: 'payment', paymentId, card: 'paid', text: '[Demo] I gave him 2500 in cash after the work.', claims: [claim('paid', 2500), claim('finished')] });
  await worker.call('POST', `/cases/${c._id}/answer`, { stance: 'disagree', card: 'not_paid', text: '[Demo] The work was finished but I did not get the money.', claims: [claim('not_paid'), claim('finished')] });
  return c.code;
}

async function decided(customer, worker, admin) {
  const b = await finished(customer, worker, 'ac.demo@example.com', 'ac_gas', 1500, 'the AC in the bedroom.');
  const { case: c } = await customer.call('POST', `/bookings/${b._id}/cases`, { kind: 'damage', card: 'damage', text: '[Demo] The paint on the wall is broken.', claims: [claim('damage')] });
  await worker.call('POST', `/cases/${c._id}/answer`, { stance: 'agree', text: '[Demo] A small part of the paint came off.', claims: [claim('damage')] });
  const { case: seen } = (await admin.call('GET', `/admin/cases/${c._id}`));
  await admin.call('PATCH', `/admin/cases/${c._id}/decision`, { decision: 'partly_right', note: 'Both say that a small part of the paint came off. Please agree together how it is repaired.', version: seen.version });
  return c.code;
}

async function seed(uri) {
  process.env.MONGO_URI = uri; // the app started below must never open another database
  const { createApp } = await import('../app.js');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  let server;
  try {
    if (await Booking.exists({ synthetic: true, description: `${MARK}: the AC in the bedroom.` })) {
      console.log('Module 9 demo data is already there: nothing added.');
      return;
    }
    server = await new Promise((resolve, reject) => { const s = createApp().listen(0, '127.0.0.1', () => resolve(s)); s.once('error', reject); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const [customer, neighbour, electrician, technician] = await Promise.all(['customer', 'customer02', 'worker', 'ac'].map((name) => person(base, `${name}.demo@example.com`)));
    const admin = await person(base, DEMO_ADMIN.email, DEMO_ADMIN.passphrase);
    const codes = [await waitingForTheWorker(neighbour, electrician), await readyForTheAdmin(customer, technician), await decided(customer, technician, admin)];
    console.log(`Module 9 demo data added (synthetic): ${codes[0]} (waits for the worker), ${codes[1]} (ready for the admin), ${codes[2]} (decided).`);
    console.log('  see: worker.demo -> My jobs -> the kitchen wiring job -> Answer now');
    console.log('       admin.demo -> Cases -> the payment case');
  } finally {
    if (server) { server.close(); server.closeAllConnections(); }
    await mongoose.disconnect();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(async (err) => {
    console.error('Module 9 demo seed failed:', err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
}

export { main as seedModule9Demo };
