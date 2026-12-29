// Module 9: synthetic answers of the server for the tests of the case screens, and a fake microphone recorder.
import { act } from '@testing-library/react';
import { me, onboarding, PROFILE } from './mockApi';

export const CLAIM_VALUES = {
  price: 'amount', asked_more: 'amount', extra_cost: 'amount', paid: 'amount', not_paid: 'amount', came: null, not_came: null, wrong_time: null, finished: null, not_finished: null,
  bad_quality: null, damage: null, cancelled: 'who', behaviour: null,
};
export const CARDS = {
  payment: ['paid', 'not_paid', 'price', 'extra_cost'], quality: ['bad_quality', 'not_finished', 'finished', 'extra_cost'], overcharge: ['asked_more', 'price', 'extra_cost'], damage: ['damage'],
  behaviour: ['behaviour'], completion_contested: ['finished', 'not_finished', 'not_came'], no_show_contested: ['came', 'not_came', 'wrong_time'], cancellation_fault: ['cancelled', 'not_came', 'wrong_time'],
};
export const CASES_META = {
  answerDays: 3, questionMax: 300, textMax: 500, noteMin: 5, noteMax: 500, recording: { seconds: 60, maxBytes: 1572864, bitsPerSecond: 24000, keepDays: 180, withinMinutes: 30 },
  readyQuestions: ['how_much', 'when', 'how_paid', 'what_is_wrong', 'what_is_damaged', 'what_happened'], cards: CARDS, claims: CLAIM_VALUES,
};
export const claim = (kind, amount = null, who = null) => ({ kind, amount, who });
export const found = (kind, { amount = null, who = null, words = [], source = 'rules' } = {}) => ({ kind, amount, who, words, source });

const TERMS = { status: 'none', version: 0, proposedBy: null, current: null, agreed: null };
export const SUMMARY = { agreedTotal: 2500, confirmedPaid: 0, awaiting: 0, disputed: 0, balance: 2500, materials: { confirmed: 0, awaiting: 0, disputed: 0 }, records: 0, state: 'not_paid' };
export const booking = (extra = {}) => ({
  _id: 'b1', code: 'BK-2026-000001', status: 'completed', skillId: 'elec_wiring', skillName: 'House wiring', category: 'electrical_solar', preferredDate: '2026-12-22', timeSlot: 'morning', city: 'Islamabad', area: 'G-9',
  description: '', worker: { name: 'Bilal Ahmed', workerIdCode: 'DLM-2026-000077' }, customer: { name: 'Sara K.' }, actions: [], timeline: [], dispute: null, review: null, contact: null, noShow: {}, createdAt: '2026-12-20T09:00:00Z',
  region: 'ICT', terms: TERMS, termsHistory: [], payments: [], paymentSummary: SUMMARY, termsChecks: [], wageReference: null, termsActions: [], paymentActions: { record: false, respond: [] }, agreement: null, workPhotos: [],
  photoActions: { before: { add: false, left: 3 }, after: { add: false, left: 3 } }, record: { entries: 0, photoKeepDays: 180 }, cases: [], caseActions: { open: [], payments: [] }, ...extra,
});
export const caseLine = (extra = {}) => ({
  _id: 'c1', code: 'DC-2026-000001', kind: 'quality', status: 'open', openedBy: 'customer', openedAt: '2026-12-24T09:00:00Z', answerDueAt: '2026-12-27T09:00:00Z', answered: false, payment: null, decision: null, needsMe: false, ...extra,
});
export const spoken = (extra = {}) => ({ at: '2026-12-24T09:00:00Z', card: 'bad_quality', stance: null, text: 'Water comes out', claims: [claim('bad_quality')], ...extra });
export const personCase = (extra = {}) => ({
  _id: 'c1', code: 'DC-2026-000001', kind: 'quality', fromDispute: false, status: 'open', openedBy: 'customer', openedAt: '2026-12-24T09:00:00Z', answerDueAt: '2026-12-27T09:00:00Z', closedAt: null, payment: null, decision: null,
  booking: { _id: 'b1', code: 'BK-2026-000001', skillId: 'elec_wiring', skillName: 'House wiring', preferredDate: '2026-12-22', status: 'completed' }, me: 'customer', otherName: 'Bilal Ahmed',
  statement: spoken({ recording: null }), answer: null, answered: false, questions: [], cards: CARDS.quality, needsMe: false,
  actions: { answer: false, withdraw: true, reply: [], record: [], deleteRecording: true }, ...extra,
});

const base = { 'GET /notifications/unread-count': { status: 200, data: { unread: 0 } }, 'GET /meta/cases': { status: 200, data: CASES_META } };
export const asCustomer = (extra = {}) => ({ 'GET /auth/me': me('customer', { _id: 'c1' }), ...base, ...extra });
export const asWorker = (extra = {}) => ({
  'GET /auth/me': me('worker', { _id: 'w1' }), 'GET /workers/me/onboarding': onboarding({ about: true, work: true, skills: true }, '2026-11-09T10:00:00Z'), 'GET /workers/me': { status: 200, data: PROFILE }, ...base, ...extra,
});
export const detail = (extra) => ({ 'GET /bookings/b1': { status: 200, data: { booking: booking(extra) } } });
export const caseRoute = (extra) => ({ 'GET /cases/c1': { status: 200, data: { case: personCase(extra) } } });
export const refused = (status, code, errors) => ({ status, data: { code, message: 'x', ...(errors ? { errors } : {}) } });

// ---- a browser with (or without) a microphone recorder; nothing is really recorded ----
export let recorders = [];
export let tracksStopped = 0;
export function installRecorder({ types = ['audio/webm;codecs=opus'], allowed = true } = {}) {
  recorders = [];
  tracksStopped = 0;
  window.MediaRecorder = class {
    static isTypeSupported(type) { return types.includes(type); }
    constructor(stream, options) { this.stream = stream; this.options = options; this.mimeType = options.mimeType; this.state = 'inactive'; recorders.push(this); }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; act(() => { this.ondataavailable?.({ data: new Blob(['sound'], { type: this.mimeType }) }); this.onstop?.(); }); }
  };
  const stream = { getTracks: () => [{ stop: () => { tracksStopped += 1; } }] };
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: () => (allowed ? Promise.resolve(stream) : Promise.reject(new DOMException('no', 'NotAllowedError'))) } });
}
export function uninstallRecorder() {
  delete window.MediaRecorder;
  delete navigator.mediaDevices;
}
