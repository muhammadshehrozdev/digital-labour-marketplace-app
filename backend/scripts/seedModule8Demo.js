// LOCAL DEMO ONLY: adds two SYNTHETIC bookings with a work record (Module 8), so that every part of it can be seen:
//   1. an accepted job (customer01.demo and worker.demo): an agreed price and "before" photos, one of them reported to the admin
//   2. a finished job (customer.demo and ac.demo): a price change, photos before and after, a confirmed payment, and a receipt
// Part of `npm run demo:setup`, after the Module 7 seed.
//
// Nothing about the record is written here. The script starts the real app on a free port of this computer, logs the demo accounts
// in and sends the same requests as the website, so every entry, log entry and seal is made by the app at the real time. (No script
// may make a seal.) The pictures are drawn by this script and carry the word "[Demo]".
//
// Safety: only a local mongodb:// database whose name ends in "_demo" (the same guard as resetDemo.js); the app gets exactly this
// database. Both bookings, their entries and their photos are synthetic: true. Not for results (the evaluation is evaluation/sealed-record/).
//
// Run in ./backend (MongoDB running):  npm run demo:module8
import { randomUUID } from 'node:crypto';
import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import sharp from 'sharp';
import Booking from '../models/Booking.js';
import WorkerProfile from '../models/WorkerProfile.js';
import User from '../models/User.js';
import { checkDemoUri, DEFAULT_DEMO_URI } from './resetDemo.js';
import { checkWriteAllowed } from './lib/dbGuard.js';
import { DEMO_PASSWORD } from './seedModule4Demo.js';
import { pktDate } from '../services/booking/schedule.js';

const MARK = '[Demo] Module 8';

function main() {
  const uri = process.env.DEMO_MONGO_URI || DEFAULT_DEMO_URI;
  const problem = checkDemoUri(uri);
  if (problem) throw new Error(`Refusing to run: ${problem}.`);
  const allowed = checkWriteAllowed(uri, []);
  if (!allowed.ok) throw new Error(allowed.message);
  return seed(uri);
}

// A drawn picture of a wall with a socket: `after` has a new cover. No real person and no real place.
async function picture(n, after) {
  const cover = after ? '#2f7d5b' : '#9a4b3c';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="720"><rect width="960" height="720" fill="hsl(${40 + 25 * n}, 35%, ${after ? 88 : 74}%)"/>
    <rect x="${300 + 20 * n}" y="210" width="260" height="260" rx="${after ? 28 : 4}" fill="${cover}"/><circle cx="${390 + 20 * n}" cy="340" r="24" fill="#222"/><circle cx="${470 + 20 * n}" cy="340" r="24" fill="#222"/>
    ${after ? '' : `<path d="M${560 + 20 * n} 470 L${700 - 10 * n} 640" stroke="#222" stroke-width="10"/>`}<text x="40" y="690" font-size="34" fill="#333">[Demo] drawn picture ${n}, ${after ? 'after' : 'before'} the work</text></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

// The website's own requests, for one logged-in person.
async function person(base, email) {
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: DEMO_PASSWORD }) });
  if (!res.ok) throw new Error(`${email} could not log in (${res.status}): run the demo reset and the older demo seeds first.`);
  const Cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const send = async (url, body, headers = {}) => {
    const answer = await fetch(`${base}/api/bookings${url}`, { method: 'POST', headers: { Cookie, ...headers }, body });
    const data = await answer.json();
    if (!answer.ok) throw new Error(`${url}: ${answer.status} ${data.code}`);
    return data.booking;
  };
  return {
    press: (url, body = {}) => send(url, JSON.stringify(body), { 'Content-Type': 'application/json' }),
    photo: async (id, stage, n) => {
      const form = new FormData();
      form.set('stage', stage);
      form.set('consent', 'true');
      form.set('image', new Blob([await picture(n, stage === 'after')], { type: 'image/png' }), 'demo.png');
      const booking = await send(`/${id}/photos`, form);
      return booking.workPhotos.at(-1);
    },
  };
}

// A request without a price first: the booking is marked synthetic before its first step gets a seal, so entries and photos are marked too.
export async function request(customer, workerEmail, skillId, fields) {
  const profile = await WorkerProfile.findOne({ user: (await User.findOne({ email: workerEmail }))?._id }).select('workerIdCode').lean();
  if (!profile) throw new Error(`${workerEmail} is missing: run the older demo seeds first.`);
  const b = await customer.press('', { workerIdCode: profile.workerIdCode, skillId, city: 'Islamabad', ...fields });
  await Booking.updateOne({ _id: b._id }, { $set: { synthetic: true } });
  return b;
}

export const PRICE = { unit: 'job', duration: 'few_hours', materials: 'customer_buys', advance: 0, paymentTiming: 'after_work', paymentMethod: 'cash', visitCharge: 'included' };

async function acceptedJob(customer, worker) {
  const b = await request(customer, 'worker.demo@example.com', 'elec_wiring', { preferredDate: pktDate(new Date(Date.now() + 864e5)), timeSlot: 'evening', area: 'F-10', description: `${MARK}: a loose socket in the hall.` });
  await customer.press(`/${b._id}/terms`, { ...PRICE, amount: 1800, baseVersion: 0 });
  await worker.press(`/${b._id}/accept`);
  await worker.press(`/${b._id}/terms/agree`, { version: 1 });
  await customer.photo(b._id, 'before', 1);
  await worker.photo(b._id, 'before', 2);
  const unclear = await worker.photo(b._id, 'before', 3);
  await customer.press(`/${b._id}/photos/${unclear._id}/report`, { reason: 'not_this_work' });
  return b.code;
}

async function finishedJob(customer, worker) {
  const today = pktDate(new Date());
  const b = await request(customer, 'ac.demo@example.com', 'ac_gas', { preferredDate: today, timeSlot: 'any', area: 'G-9 Markaz', description: `${MARK}: the AC does not cool.` });
  await customer.press(`/${b._id}/terms`, { ...PRICE, amount: 2000, baseVersion: 0 });
  await worker.press(`/${b._id}/accept`);
  await worker.press(`/${b._id}/terms`, { ...PRICE, amount: 2500, materials: 'included_in_price', baseVersion: 1 });
  await customer.press(`/${b._id}/terms/agree`, { version: 2 });
  await customer.photo(b._id, 'before', 4);
  await worker.photo(b._id, 'before', 5);
  await worker.photo(b._id, 'after', 5);
  await worker.press(`/${b._id}/check-in`, { clientId: randomUUID(), noCode: 'other' }); // Module 10: an arrival comes before his "Work done"
  await worker.press(`/${b._id}/confirm-done`);
  await customer.press(`/${b._id}/confirm-done`);
  const paid = await customer.press(`/${b._id}/payments`, { kind: 'final', amount: 2500, method: 'cash', paidOn: today });
  await worker.press(`/${b._id}/payments/${paid.payments.at(-1)._id}/confirm`);
  return b.code;
}

async function seed(uri) {
  process.env.MONGO_URI = uri; // the app started below must never open another database
  const { createApp } = await import('../app.js');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  let server;
  try {
    if (await Booking.exists({ synthetic: true, description: `${MARK}: the AC does not cool.` })) {
      console.log('Module 8 demo data is already there: nothing added.');
      return;
    }
    server = await new Promise((resolve, reject) => { const s = createApp().listen(0, '127.0.0.1', () => resolve(s)); s.once('error', reject); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const [customer, neighbour, electrician, technician] = await Promise.all(['customer', 'customer01', 'worker', 'ac'].map((name) => person(base, `${name}.demo@example.com`)));
    const active = await acceptedJob(neighbour, electrician);
    const done = await finishedJob(customer, technician);
    console.log(`Module 8 demo data added (synthetic): ${active} (accepted, 3 photos, 1 reported) and ${done} (finished, 3 photos, paid, with a receipt).`);
    if (!process.env.SEAL_KEY) console.log('  note: SEAL_KEY is not set, so the steps have entries but no signature, and there is no receipt.');
    console.log(`  see: customer.demo -> My bookings -> the AC job -> Open the work record; worker.demo -> My jobs -> ${active}`);
    console.log('       admin.demo -> Work records (Check now, the reported photo)');
  } finally {
    if (server) { server.close(); server.closeAllConnections(); }
    await mongoose.disconnect();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(async (err) => {
    console.error('Module 8 demo seed failed:', err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
}

export { main as seedModule8Demo };
