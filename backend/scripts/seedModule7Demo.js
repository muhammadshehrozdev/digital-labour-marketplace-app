// LOCAL DEMO ONLY: adds SYNTHETIC electricians in Islamabad and Rawalpindi, so that "Workers for this job" of the demo
// customer's open job (Module 6 seed: house wiring and sockets, Islamabad) shows every case of "Best match": checked proof,
// finished work, a nearby worker, a Busy worker, a worker without the exact skill, and a new worker at place 5. Part of `npm run demo:setup`, after the Module 6 seed.
//
// Nothing about the order is written here: the seed makes profiles, finished bookings, reviews and approved proof, and the
// app's own code computes the snapshots and the order. The proof pictures are drawn by this script ("[Demo]"), go through the
// app's own photo pipeline, and are written to the audit log like any upload and approval.
//
// Safety: only a local mongodb:// database whose name ends in "_demo" (the same guard as resetDemo.js). Every name ends in
// "(synthetic)", every booking and review is synthetic: true. Not for results (the evaluation is evaluation/matching/).
//
// Run in ./backend (MongoDB running):  npm run demo:module7
import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import sharp from 'sharp';
import Booking from '../models/Booking.js';
import Evidence from '../models/Evidence.js';
import Review from '../models/Review.js';
import User from '../models/User.js';
import WorkerProfile from '../models/WorkerProfile.js';
import { checkDemoUri, DEFAULT_DEMO_URI } from './resetDemo.js';
import { checkWriteAllowed } from './lib/dbGuard.js';
import { DEMO_PASSWORD } from './seedModule4Demo.js';
import { regionOf } from '../config/regions.js';
import { skillById } from '../config/skillTaxonomy.js';
import { writeAudit } from '../services/audit.js';
import { nextBookingCode } from '../services/booking/lifecycle.js';
import { pktDate, scheduledStartFor } from '../services/booking/schedule.js';
import { dHash, processImage, sha256 } from '../services/evidence/image.js';
import { recomputeSkillSummary } from '../services/evidence/skillSummary.js';
import * as storage from '../services/evidence/storage.js';
import { recomputeReputation } from '../services/reputation/recompute.js';

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const BOTH = ['elec_wiring', 'elec_fittings'];
const event = (from, to, by, at, reason = null) => ({ from, to, by, at, reason });

// jobs: finished jobs; stars: the reviews of the first ones; proof: skills with an approved photo
const WORKERS = [
  { key: 'proof', name: 'Demo Electrician Proof (synthetic)', skills: BOTH, years: 9, verified: true, jobs: 6, stars: [5, 5, 4], proof: BOTH },
  { key: 'reviews', name: 'Demo Electrician Reviews (synthetic)', skills: BOTH, years: 5, verified: false, jobs: 12, stars: [5, 5, 5, 4, 5, 5] },
  { key: 'rawalpindi', name: 'Demo Electrician Rawalpindi (synthetic)', skills: BOTH, years: 11, verified: true, jobs: 7, stars: [5, 5, 5, 5], proof: ['elec_wiring'], city: 'Rawalpindi' },
  { key: 'steady', name: 'Demo Electrician Steady (synthetic)', skills: BOTH, years: 12, verified: true, jobs: 8, stars: [4, 5, 5, 5] },
  { key: 'evening', name: 'Demo Electrician Evening (synthetic)', skills: [...BOTH, 'elec_ups'], years: 10, verified: true, jobs: 5, stars: [5, 4, 5] },
  { key: 'busy', name: 'Demo Electrician Busy (synthetic)', skills: BOTH, years: 8, verified: true, jobs: 6, stars: [5, 5], availability: 'Busy' },
  { key: 'solar', name: 'Demo Solar Installer (synthetic)', skills: ['elec_solar', 'elec_ups'], years: 6, verified: true, jobs: 4, stars: [5, 5], jobSkill: 'elec_solar' },
  { key: 'new1', name: 'Demo New Electrician 1 (synthetic)', skills: BOTH, years: 2, verified: false, jobs: 0, stars: [] },
  { key: 'new2', name: 'Demo New Electrician 2 (synthetic)', skills: BOTH, years: 1, verified: false, jobs: 0, stars: [] },
];

function main() {
  const uri = process.env.DEMO_MONGO_URI || DEFAULT_DEMO_URI;
  const problem = checkDemoUri(uri);
  if (problem) throw new Error(`Refusing to run: ${problem}.`);
  const allowed = checkWriteAllowed(uri, []);
  if (!allowed.ok) throw new Error(allowed.message);
  return seed(uri);
}

async function addWorker(spec, n) {
  const user = await User.create({ name: spec.name, email: `m7.${spec.key}.demo@example.com`, phone: `030000007${String(n).padStart(2, '0')}`, role: 'worker', password: DEMO_PASSWORD });
  const profile = await WorkerProfile.create({
    user: user._id, occupation: 'Electrician', category: 'electrical_solar', city: spec.city ?? 'Islamabad', availability: spec.availability ?? 'Available', experienceYears: spec.years,
    hourlyRate: 450 + 50 * n, dailyRate: 2800 + 200 * n, verificationStatus: spec.verified ? 'Verified' : 'Unverified', bio: 'Synthetic demo profile for the local preview (Module 7).',
    skills: spec.skills.map((id) => ({ skillId: id, name: skillById(id).name, category: 'electrical_solar', addedVia: 'manual' })), onboardingCompletedAt: new Date(),
  });
  return { user, profile, spec };
}

// one finished job that both people confirmed, `daysAgo` days ago, and its review when there are stars
async function finishedJob(w, customer, skillId, daysAgo, stars) {
  const start = scheduledStartFor(pktDate(new Date(Date.now() - daysAgo * DAY)), 'morning');
  const [created, done] = [new Date(start.getTime() - 3 * DAY), new Date(start.getTime() + 4 * HOUR)];
  const accepted = new Date(created.getTime() + HOUR);
  const both = new Date(done.getTime() + HOUR);
  const { city } = w.profile;
  const b = await Booking.create({
    code: await nextBookingCode(), customer: customer._id, worker: w.profile._id, workerUser: w.user._id, skillId, skillName: skillById(skillId).name, category: 'electrical_solar',
    preferredDate: pktDate(start), timeSlot: 'morning', scheduledStart: start, city, region: regionOf(city), area: 'G-10', description: '[Demo] Electrical work at home.', status: 'completed', outcome: 'completed',
    acceptedAt: accepted, workerConfirmedAt: done, customerConfirmedAt: both, completedAt: both, completionMethod: 'both', closedAt: both, synthetic: true,
    statusHistory: [event(null, 'requested', 'customer', created), event('requested', 'accepted', 'worker', accepted), event('accepted', 'accepted', 'worker', done, 'confirmed_done'), event('accepted', 'completed', 'customer', both, 'both_confirmed')],
  });
  await Booking.collection.updateOne({ _id: b._id }, { $set: { createdAt: created, updatedAt: both } });
  if (!stars) return;
  const r = await Review.create({ booking: b._id, worker: w.profile._id, workerUser: w.user._id, customer: customer._id, skillId, rating: stars, comment: '[Demo] The work was done as agreed.', onTime: 'yes', synthetic: true });
  const at = new Date(both.getTime() + HOUR);
  await Review.collection.updateOne({ _id: r._id }, { $set: { createdAt: at, updatedAt: at } });
}

// A drawn picture (no real certificate, no real person), through the app's own photo pipeline, approved by the demo admin.
async function approvedProof(w, skillId, admin, n) {
  const bars = Array.from({ length: 7 }, (_, i) => `<rect x="${60 + 100 * i}" y="${120 + 45 * ((i * (n + 2)) % 5)}" width="70" height="${120 + 40 * ((i + n) % 4)}" fill="hsl(${(60 * n + 40 * i) % 360}, 60%, 55%)"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#f4f1ea"/>${bars}<text x="60" y="560" font-size="36" fill="#333">[Demo] synthetic certificate ${n}</text></svg>`;
  const photo = await processImage(await sharp(Buffer.from(svg)).png().toBuffer());
  const fileId = await storage.save(photo.data, { contentType: photo.contentType });
  const now = new Date();
  const e = await Evidence.create({
    worker: w.user._id, profile: w.profile._id, skillId, skillName: skillById(skillId).name, type: 'certificate', title: `[Demo] Synthetic certificate ${n}`, status: 'approved', reviewNote: '[Demo] Synthetic proof.',
    reviewedBy: admin._id, reviewedAt: now, consentAt: now, fileId, contentType: photo.contentType, size: photo.size, width: photo.width, height: photo.height, sha256: sha256(photo.data), dhash: await dHash(photo.data),
  });
  await writeAudit({ actor: w.user._id, actorRole: 'worker', action: 'evidence.uploaded', targetType: 'Evidence', targetId: e._id, toState: 'pending', details: { skillId, type: 'certificate', possibleDuplicate: null } });
  await writeAudit({ actor: admin._id, actorRole: 'admin', action: 'evidence.approved', targetType: 'Evidence', targetId: e._id, fromState: 'pending', toState: 'approved', reason: '[Demo] Synthetic proof.', details: { skillId, reasonCode: null } });
  await recomputeSkillSummary(w.user._id, skillId);
}

async function seed(uri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    if (await User.exists({ email: 'm7.proof.demo@example.com' })) {
      console.log('Module 7 demo data is already there: nothing added.');
      return;
    }
    const admin = await User.findOne({ role: 'admin' });
    const emails = Array.from({ length: 12 }, (_, i) => `customer${String(i + 1).padStart(2, '0')}.demo@example.com`);
    const customers = await User.find({ email: mongoose.trusted({ $in: emails }) }).sort({ email: 1 });
    if (!admin || customers.length < 12) throw new Error('Run the demo reset and the Module 4 demo seed first (the demo accounts are missing).');

    let proofs = 0;
    for (const [i, spec] of WORKERS.entries()) {
      const w = await addWorker(spec, i + 1);
      for (let j = 0; j < spec.jobs; j += 1) await finishedJob(w, customers[(i * 3 + j) % 12], spec.jobSkill ?? BOTH[j % 2], 6 + 7 * j + i, spec.stars[j]);
      for (const skillId of spec.proof ?? []) {
        proofs += 1;
        await approvedProof(w, skillId, admin, proofs);
      }
      if (spec.jobs > 0) await recomputeReputation(w.profile._id);
    }
    console.log(`Module 7 demo data added (synthetic): ${WORKERS.length} electricians (m7.*.demo@example.com), ${WORKERS.reduce((s, x) => s + x.jobs, 0)} finished jobs, ${proofs} approved photos of proof.`);
    console.log('  see: customer.demo -> My job requests -> the open electrical job -> Choose a worker ("Best match")');
    console.log('       admin.demo -> Job requests -> the same job -> How workers are ordered');
  } finally {
    await mongoose.disconnect();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(async (err) => {
    console.error('Module 7 demo seed failed:', err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
}

export { main as seedModule7Demo };
