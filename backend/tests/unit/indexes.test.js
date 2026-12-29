// The indexes the queries need exist in the schemas.
import { describe, test, expect } from 'vitest';
import AuditLog from '../../models/AuditLog.js';
import User from '../../models/User.js';
import WorkerProfile from '../../models/WorkerProfile.js';
import Notification from '../../models/Notification.js';
import SavedWorker from '../../models/SavedWorker.js';
import JobRequest from '../../models/JobRequest.js';
import Booking from '../../models/Booking.js';
import WorkRecordEntry from '../../models/WorkRecordEntry.js';
import WorkPhoto from '../../models/WorkPhoto.js';
import RecordCheck from '../../models/RecordCheck.js';
import DisputeCase from '../../models/DisputeCase.js';
import CaseEntry from '../../models/CaseEntry.js';
import JobVisit from '../../models/JobVisit.js';
import VisitEntry from '../../models/VisitEntry.js';
import SafetyReport from '../../models/SafetyReport.js';

const keysOf = (model) => model.schema.indexes().map(([keys]) => JSON.stringify(keys));

describe('indexes', () => {
  test('audit log: by actor and by action, newest first', () => {
    expect(keysOf(AuditLog)).toEqual(expect.arrayContaining([JSON.stringify({ actor: 1, seq: -1 }), JSON.stringify({ action: 1, seq: -1 })]));
  });
  test('users: role + status for the admin Users page', () => {
    expect(keysOf(User)).toContain(JSON.stringify({ role: 1, status: 1, createdAt: -1 }));
  });
  test('worker profiles: identity queue and the directory sort keys', () => {
    expect(keysOf(WorkerProfile)).toEqual(expect.arrayContaining([
      JSON.stringify({ verificationStatus: 1, identityRequestedAt: 1 }),
      JSON.stringify({ approvedEvidenceCount: -1, _id: -1 }),
      JSON.stringify({ experienceYears: -1, _id: -1 }),
    ]));
  });
  test('notifications expire after 180 days; saved workers are unique per customer', () => {
    const ttl = Notification.schema.indexes().find(([keys, options]) => keys.createdAt === 1 && options.expireAfterSeconds);
    expect(ttl[1].expireAfterSeconds).toBe(180 * 24 * 60 * 60);
    const unique = SavedWorker.schema.indexes().find(([keys]) => keys.customer === 1 && keys.profile === 1);
    expect(unique[1].unique).toBe(true);
  });
  test('Module 6: job requests by code (unique), by customer and by state and trade; bookings by job (partial)', () => {
    expect(keysOf(JobRequest)).toEqual(expect.arrayContaining([
      JSON.stringify({ code: 1 }), JSON.stringify({ customer: 1, createdAt: -1 }), JSON.stringify({ status: 1, category: 1, createdAt: -1 }),
    ]));
    expect(JobRequest.schema.indexes().find(([keys]) => keys.code === 1)[1].unique).toBe(true);
    const byJob = Booking.schema.indexes().find(([keys]) => keys.jobRequest === 1);
    expect(byJob[0]).toEqual({ jobRequest: 1, createdAt: -1 });
    expect(byJob[1].partialFilterExpression).toEqual({ jobRequest: { $exists: true } });
  });
  test('Module 8: one chain per booking, one entry per step, no fourth photo, the same picture once', () => {
    const unique = (model) => model.schema.indexes().filter(([, o]) => o.unique).map(([keys, o]) => [Object.keys(keys).join(' '), o.partialFilterExpression ?? null]);
    expect(unique(WorkRecordEntry)).toEqual([['booking n', null], ['booking key', null]]);
    expect(unique(WorkPhoto)).toEqual([['booking by stage slot', { status: 'kept' }], ['booking sha256', { status: 'kept' }]]);
    expect(keysOf(RecordCheck)).toContain(JSON.stringify({ at: -1 }));
    // the log entries of one booking: read by every record page and every receipt check
    expect(AuditLog.schema.indexes()).toContainEqual([{ 'details.code': 1, seq: 1 }, expect.objectContaining({ partialFilterExpression: { action: 'record.sealed' } })]);
  });
  test('Module 9: one open new case per booking, each kind once, one chain per case; the queue and the earlier decisions', () => {
    const unique = (model) => model.schema.indexes().filter(([, o]) => o.unique).map(([keys, o]) => [Object.keys(keys).join(' '), o.partialFilterExpression ?? null]);
    expect(unique(DisputeCase)).toEqual([['code', null], ['booking key', null], ['booking', { status: 'open', fromDispute: false }]]);
    expect(unique(CaseEntry)).toEqual([['booking n', null], ['booking key', null]]);
    expect(keysOf(DisputeCase)).toEqual(expect.arrayContaining([JSON.stringify({ status: 1, openedAt: 1 }), JSON.stringify({ countedAgainst: 1, closedAt: -1 })]));
  });
  test('Module 10: one visit per booking, one chain of its entries, reports by code and state; the saved places for the daily job', () => {
    const unique = (model) => model.schema.indexes().filter(([, o]) => o.unique).map(([keys]) => Object.keys(keys).join(' '));
    expect(unique(JobVisit)).toEqual(['booking']);
    expect(unique(VisitEntry)).toEqual(['booking n', 'booking key']);
    expect(unique(SafetyReport)).toEqual(['code']);
    expect(keysOf(SafetyReport)).toEqual(expect.arrayContaining([JSON.stringify({ status: 1, at: -1 }), JSON.stringify({ booking: 1 })]));
    expect(JobVisit.schema.indexes()).toContainEqual([{ placeSavedAt: 1 }, expect.objectContaining({ partialFilterExpression: { place: { $exists: true } } })]);
  });
});
