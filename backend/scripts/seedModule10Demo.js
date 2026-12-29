// LOCAL DEMO ONLY: adds three SYNTHETIC jobs (Module 10), so that every part of the arrival can be seen:
//   1. a finished job whose arrival was confirmed by the customer ("Yes, the worker is here") (customer.demo and ac.demo)
//   2. a job with an open day, confirmed with the code (customer02.demo and worker.demo)
//   3. a job with an arrival without a code, a safety list with "Not possible here" and a report to the admin (customer.demo and ac.demo)
// Part of `npm run demo:setup`, after the Module 9 seed.
//
// Nothing about an arrival is written here. Like the two older seeds it starts the real app on a free port of this computer and sends the same
// requests as the website. No place is ever sent: a made-up place would be a made-up proof. Every text begins with "[Demo]".
//
// Safety: only a local mongodb:// database whose name ends in "_demo" (the same guard as resetDemo.js).
//
// Run in ./backend (MongoDB running):  npm run demo:module10
import { randomUUID } from 'node:crypto';
import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import { checkDemoUri, DEFAULT_DEMO_URI } from './resetDemo.js';
import { checkWriteAllowed } from './lib/dbGuard.js';
import { PRICE, request } from './seedModule8Demo.js';
import { person } from './seedModule9Demo.js';
import { pktDate } from '../services/booking/schedule.js';

const MARK = '[Demo] Module 10';

function main() {
  const uri = process.env.DEMO_MONGO_URI || DEFAULT_DEMO_URI;
  const problem = checkDemoUri(uri);
  if (problem) throw new Error(`Refusing to run: ${problem}.`);
  const allowed = checkWriteAllowed(uri, []);
  if (!allowed.ok) throw new Error(allowed.message);
  return seed(uri);
}

// A job of today, accepted, with an agreed price.
async function accepted(customer, worker, workerEmail, skillId, amount, text) {
  const b = await request(customer, workerEmail, skillId, { preferredDate: pktDate(new Date()), timeSlot: 'any', area: 'F-10 Markaz', description: `${MARK}: ${text}` });
  await customer.press(`/${b._id}/terms`, { ...PRICE, amount, baseVersion: 0 });
  await worker.press(`/${b._id}/accept`);
  return worker.press(`/${b._id}/terms/agree`, { version: 1 });
}
const withoutCode = (worker, b, noCode) => worker.press(`/${b._id}/check-in`, { clientId: randomUUID(), noCode, readingProblem: 'skipped' });

async function confirmedByTheCustomer(customer, worker) {
  const b = await accepted(customer, worker, 'ac.demo@example.com', 'ac_gas', 2000, 'the AC in the guest room.');
  await withoutCode(worker, b, 'phone_off');
  await customer.press(`/${b._id}/arrival`, { here: true });
  await worker.press(`/${b._id}/day-end`, { clientId: randomUUID() });
  await worker.press(`/${b._id}/confirm-done`);
  await customer.press(`/${b._id}/confirm-done`);
  return b.code;
}

async function openDay(customer, worker) {
  const b = await accepted(customer, worker, 'worker.demo@example.com', 'elec_wiring', 4500, 'new wiring in the living room.');
  const { booking: seen } = await customer.call('GET', `/bookings/${b._id}`); // the customer opens the page and says the code at the door
  const arrived = await worker.press(`/${b._id}/check-in`, { clientId: randomUUID(), code: seen.visit.code });
  await worker.press(`/${b._id}/checklist`, { answers: arrived.safetyItems.map((item) => ({ item, answer: 'done' })) });
  return b.code;
}

async function withoutACode(customer, worker) {
  const b = await accepted(customer, worker, 'ac.demo@example.com', 'ac_gas', 2500, 'the AC in the office.');
  const arrived = await withoutCode(worker, b, 'refuses');
  await worker.press(`/${b._id}/checklist`, { answers: arrived.safetyItems.map((item) => ({ item, answer: item === 'power_off' ? 'not_possible' : 'done' })) });
  await worker.press(`/${b._id}/safety-reports`, { kind: 'danger', text: '[Demo] The main power cannot be switched off.' });
  return b.code;
}

async function seed(uri) {
  process.env.MONGO_URI = uri; // the app started below must never open another database
  const { createApp } = await import('../app.js');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  let server;
  try {
    if (await Booking.exists({ synthetic: true, description: `${MARK}: the AC in the office.` })) {
      console.log('Module 10 demo data is already there: nothing added.');
      return;
    }
    server = await new Promise((resolve, reject) => { const s = createApp().listen(0, '127.0.0.1', () => resolve(s)); s.once('error', reject); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const [customer, neighbour, electrician, technician] = await Promise.all(['customer', 'customer02', 'worker', 'ac'].map((name) => person(base, `${name}.demo@example.com`)));
    const codes = [await confirmedByTheCustomer(customer, technician), await openDay(neighbour, electrician), await withoutACode(customer, technician)];
    console.log(`Module 10 demo data added (synthetic): ${codes[0]} (finished, arrival confirmed by the customer), ${codes[1]} (open day), ${codes[2]} (no code, one safety report).`);
    console.log('  see: worker.demo -> My jobs -> the living room job -> Finished for today');
    console.log('       customer.demo -> My bookings -> the office AC -> "Is the worker with you?"');
    console.log('       admin.demo -> Safety reports');
  } finally {
    if (server) { server.close(); server.closeAllConnections(); }
    await mongoose.disconnect();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(async (err) => {
    console.error('Module 10 demo seed failed:', err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
}

export { main as seedModule10Demo };
