// Plain-data builders for the matching engine tests (Module 7). No database.
import { toMatchingQuery } from '../../services/jobs/matchingQuery.js';
import { matchCandidate } from '../../services/matching/factors.js';

export const PLUMBING = 'plumbing_sanitary';
export const makeJob = (over = {}) => ({
  _id: 'job-1',
  category: PLUMBING,
  skills: [{ skillId: 'plumb_leak', name: 'Water leak repair' }, { skillId: 'plumb_geyser', name: 'Geyser installation' }],
  taskType: 'repair', city: 'Rawalpindi', preferredDate: null, timeSlot: null, urgent: false, budget: { amount: 5000, unit: 'job' }, description: 'text',
  ...over,
});

// proof: 'none' | 'weak' | 'moderate' | 'strong' | 'disputed' | 'pending'
export const makeSkill = (skillId, proof = 'none', category = PLUMBING) => ({
  skillId,
  name: skillId,
  category,
  evidenceSummary: proof === 'disputed' ? { status: 'disputed', approved: 1, strength: 'weak' }
    : proof === 'pending' ? { status: 'evidence_pending', approved: 0, strength: 'none' }
      : proof === 'none' ? { status: 'self_declared', approved: 0, strength: 'none' }
        : { status: 'verified', approved: 1, strength: proof },
});

// perSkill: { skillId: finished jobs }; other fields as in services/reputation/snapshot.js
export function makeSnapshot({ expected = 0.8, reliability = 0.5, perSkill = {}, reviewCount = 0, ratingAverage = null, early = 0, late = 0, noShows = 0, acceptedTotal } = {}) {
  const completed = Object.values(perSkill).reduce((a, b) => a + b, 0);
  return {
    engineVersion: 'rep-2',
    baseRate: 0.8,
    public: {
      ratingAverage, reviewCount, depth: reviewCount ? 'few' : 'none', completedJobs: completed,
      workerCancelledEarly: early, workerCancelledLate: late, noShows,
      perSkill: Object.entries(perSkill).map(([skillId, completedJobs]) => ({ skillId, completedJobs, reviewCount: 0, ratingAverage: null, lastCompletedAt: null })),
    },
    score: { expected, uncertainty: 0.3, cautious: 0.5, depth: 'some' },
    reliability: { expected: reliability, uncertainty: 0.3, depth: 'some', completed, workerCancelledEarly: early, workerCancelledLate: late, noShows, acceptedTotal: acceptedTotal ?? completed + early + late + noShows },
  };
}

export const makeWorker = (over = {}) => ({
  _id: 'w1', city: 'Rawalpindi', availability: 'Available', verificationStatus: 'Unverified', experienceYears: null,
  skills: [makeSkill('plumb_leak'), makeSkill('plumb_geyser')], updatedAt: new Date('2026-12-01T00:00:00Z'), reputation: null,
  ...over,
});

export const candidate = (worker, job = makeJob(), extra = {}) => matchCandidate({ query: toMatchingQuery(job), worker: makeWorker(worker), newWorkerValue: 0.8, dayBookings: [], ...extra });

// The four workers of the worked example
export const EXAMPLE = {
  A: { _id: 'a', skills: [makeSkill('plumb_leak', 'strong'), makeSkill('plumb_geyser')], experienceYears: 12, verificationStatus: 'Verified',
    reputation: makeSnapshot({ expected: 0.9, reliability: 0.9, perSkill: { plumb_leak: 4, plumb_geyser: 2, plumb_pump: 2 }, reviewCount: 5, ratingAverage: 4.6 }) },
  B: { _id: 'b', skills: [makeSkill('plumb_leak', 'moderate')], experienceYears: 4, city: 'Islamabad', availability: 'Busy' },
  C: { _id: 'c', skills: [makeSkill('plumb_pump')], experienceYears: 15, verificationStatus: 'Verified',
    reputation: makeSnapshot({ expected: 0.95, reliability: 0.9, perSkill: { plumb_pump: 8 }, reviewCount: 6, ratingAverage: 4.8 }) },
  D: { _id: 'd', experienceYears: 2, availability: 'Busy' },
};
