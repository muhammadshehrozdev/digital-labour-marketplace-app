// Module 6: the pictures and words of a job request, and the request bodies. PURE helpers: the server
// decides every state and every button (job.actions); these only choose icons and words, and build EXACTLY the
// documented request bodies: never `analysis`, `customer`, `code` or `status`.
import {
  Archive, CircleCheck, CircleHelp, CircleSlash, Ellipsis, FolderOpen, Hammer, HandHeart, Handshake, Hourglass, PlugZap,
  Settings2, SprayCan, TimerOff, Truck, UserCheck, Wrench,
} from 'lucide-react';
import { addDays } from '../booking/bookingText';
import { amountOf } from '../wage/wageLogic';
import { formatRupees } from '../../utils/masks';
import { meaningfulWords } from './displayWords';

export const TASK_TYPES = Object.freeze(['install', 'repair', 'service', 'new_work', 'cleaning', 'moving', 'household_help']);
// "none" is the screen's "Not sure" (taskType null)
export const TASK_ICONS = Object.freeze({
  install: PlugZap, repair: Wrench, service: Settings2, new_work: Hammer, cleaning: SprayCan, moving: Truck, household_help: HandHeart, none: CircleHelp,
});

export const JOB_STATES = Object.freeze(['open', 'requested', 'accepted', 'done', 'expired', 'closed']);
export const STATE_LOOK = Object.freeze({
  open: { tone: 'primary', icon: FolderOpen },
  requested: { tone: 'warning', icon: Hourglass },
  accepted: { tone: 'primary', icon: Handshake },
  done: { tone: 'success', icon: CircleCheck },
  expired: { tone: 'neutral', icon: TimerOff },
  closed: { tone: 'neutral', icon: Archive },
});

export const CLOSE_REASONS = Object.freeze(['work_done', 'not_needed', 'found_elsewhere', 'other']);
export const CLOSE_ICONS = Object.freeze({ work_done: CircleCheck, not_needed: CircleSlash, found_elsewhere: UserCheck, other: Ellipsis });

// The screen's day choice: today / tomorrow / pick (a date) / none ("Not decided").
export const DAY_CHOICES = Object.freeze(['today', 'tomorrow', 'pick', 'none']);
// The time of day: the booking slots plus "none" ("Not decided", timeSlot null).
export const TIME_CHOICES = Object.freeze(['morning', 'afternoon', 'evening', 'any', 'none']);
export const BUDGET_UNITS = Object.freeze(['job', 'day', 'hour']);

// A saved date -> the day choice of the form.
export function dayChoiceOf(preferredDate, today) {
  if (!preferredDate) return { day: 'none', date: '' };
  if (preferredDate === today) return { day: 'today', date: '' };
  if (preferredDate === addDays(today, 1)) return { day: 'tomorrow', date: '' };
  return { day: 'pick', date: preferredDate };
}

// The form's day choice -> YYYY-MM-DD or null.
export function dateOf(day, date, today) {
  if (day === 'today') return today;
  if (day === 'tomorrow') return addDays(today, 1);
  if (day === 'pick') return date || null;
  return null;
}

// Every word that led to a suggestion (the union of the "matched" lists), for "Words we found: …".
export function wordsFound(analysis) {
  if (!analysis) return [];
  const lists = [
    analysis.category?.matched, ...(analysis.skills ?? []).map((s) => s.matched), analysis.taskType?.matched, analysis.city?.matched,
    analysis.when?.matched, analysis.timeSlot?.matched, analysis.urgent?.matched, analysis.budget?.matched,
  ];
  return [...new Set(lists.flatMap((l) => l ?? []))];
}

// The budget part of the form -> the body value: both or neither (the server answers JOB_BUDGET_INCOMPLETE otherwise).
export function budgetOf(budget) {
  const amount = amountOf(budget?.amount ?? '');
  if (!amount && !budget?.unit) return null;
  return { amount: amount || null, unit: budget?.unit ?? null };
}

// POST /api/job-requests — exactly the documented fields.
export function createBody({ text, inputMode, form, today }) {
  return {
    description: text.trim(),
    inputMode,
    category: form.category,
    skills: [...form.skills],
    taskType: form.taskType ?? null,
    city: form.city.trim(),
    area: form.area.trim(),
    preferredDate: dateOf(form.day, form.date, today),
    timeSlot: form.timeSlot ?? null,
    urgent: form.urgent === true,
    budget: budgetOf(form.budget),
  };
}

const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const sameBudget = (a, b) => (a === null && b === null) || (a !== null && b !== null && a.amount === b.amount && a.unit === b.unit);

// PATCH /api/job-requests/:id — baseVersion and only the fields that changed (an unchanged field is not sent).
export function editBody({ job, text, inputMode, form, today }) {
  const next = createBody({ text, inputMode, form, today });
  const body = { baseVersion: job.version };
  if (next.description !== job.description) {
    body.description = next.description;
    body.inputMode = inputMode;
  }
  if (next.category !== job.category) body.category = next.category;
  if (!sameList(next.skills, (job.skills ?? []).map((s) => s.skillId))) body.skills = next.skills;
  if (next.taskType !== (job.taskType ?? null)) body.taskType = next.taskType;
  if (next.city !== job.city) body.city = next.city;
  if (next.area !== job.area) body.area = next.area;
  if (next.preferredDate !== (job.preferredDate ?? null)) body.preferredDate = next.preferredDate;
  if (next.timeSlot !== (job.timeSlot ?? null)) body.timeSlot = next.timeSlot;
  if (next.urgent !== (job.urgent === true)) body.urgent = next.urgent;
  if (!sameBudget(next.budget, job.budget ?? null)) body.budget = next.budget;
  return body;
}

// The form of a saved job (the edit page).
export function formOf(job, today, formatAmount) {
  return {
    category: job.category,
    skills: (job.skills ?? []).map((s) => s.skillId),
    taskType: job.taskType ?? null,
    city: job.city ?? '',
    area: job.area ?? '',
    ...dayChoiceOf(job.preferredDate, today),
    timeSlot: job.timeSlot ?? null,
    urgent: job.urgent === true,
    budget: job.budget ? { amount: formatAmount(String(job.budget.amount)), unit: job.budget.unit } : { amount: '', unit: null },
  };
}

export const EMPTY_FORM = Object.freeze({
  category: null, skills: [], taskType: null, city: '', area: '', day: 'none', date: '', timeSlot: null, urgent: false, budget: { amount: '', unit: null },
});

// Client checks before saving (the server checks everything again). Keys are dictionary keys or server codes.
// savedDate: the job's saved day (the edit page): an unchanged day is not checked again, so an open job whose day has
// passed can still be edited. amountMin / amountMax: the budget's limits.
export function checkForm(form, today, { maxDays = 30, savedDate = null, amountMin = 100, amountMax = 5000000 } = {}) {
  const errors = {};
  if (!form.category) errors.category = 'jobs.form.needTrade';
  if (form.city.trim().length < 2) errors.city = 'jobs.form.needCity';
  if (form.area.trim().length < 2) errors.area = 'jobs.form.needArea';
  if (form.day === 'pick' && !(savedDate && form.date === savedDate)) {
    if (!form.date) errors.date = 'jobs.form.needDate';
    else if (form.date < today || form.date > addDays(today, maxDays)) errors.date = { code: 'BOOKING_DATE_RANGE', params: { max: maxDays } };
  }
  const amount = amountOf(form.budget?.amount ?? '');
  if (Boolean(amount) !== Boolean(form.budget?.unit)) errors.budget = { code: 'JOB_BUDGET_INCOMPLETE' };
  else if (amount && amount < amountMin) errors.budget = { key: 'jobs.budget.tooSmall', params: { min: formatRupees(String(amountMin)) } };
  else if (amount && amount > amountMax) errors.budget = { key: 'jobs.budget.tooLarge', params: { max: formatRupees(String(amountMax)) } };
  return errors;
}

// "Budget: Rs 2,000 for the whole job" (money(n) formats the amount), or "No budget written".
export function budgetLine(t, money, budget) {
  return budget ? t(`jobs.budget.line.${budget.unit}`, { amount: money(budget.amount) }) : t('jobs.budget.none');
}

// The one waiting or accepted booking of a job (for "This job is already with a worker" and its link).
export const openBookingOf = (job) => (job?.bookings ?? []).find((b) => b.status === 'requested' || b.status === 'accepted') ?? null;

// The job's day for a request: today / tomorrow / a date within 30 days; a missing or past day -> tomorrow (noted).
export function requestDayOf(preferredDate, today) {
  if (preferredDate === today) return { day: 'today', date: '', moved: false };
  if (preferredDate === addDays(today, 1)) return { day: 'tomorrow', date: '', moved: false };
  if (preferredDate && preferredDate > today && preferredDate <= addDays(today, 30)) return { day: 'pick', date: preferredDate, moved: false };
  return { day: 'tomorrow', date: '', moved: true };
}

// The same rows as `npm run jobs:try` (backend/scripts/jobsTry.js): the suggestion and the words that led to it.
// The admin's one-line description of a method: its name, the analyzer and word-list versions, and
// the model when there is one ("trained on a synthetic dataset prepared for this project" only when the server says
// trainedOn = 'synthetic_benchmark'). The name comes from the dictionary (all three languages); the server's English
// name is the fallback.
// "How does this work?" on the first step (DescribeJob.jsx): which sentence fits the live method. The
// gated hybrid says a trade is suggested only for clear words; a server still on the plain hybrid keeps its sentence.
export function howKey(method) {
  if (method === 'hybrid_gated') return 'jobs.describe.howGated';
  return method && method !== 'rules' ? 'jobs.describe.howHybrid' : 'jobs.describe.how';
}

export function methodLine(t, { method, methodName, versions }, trainedOn = null) {
  const key = `jobs.method.${method}`;
  const name = t(key) === key ? methodName : t(key);
  const values = { method: name, analyzer: versions.analyzer, phrases: versions.phrases, model: versions.model };
  if (!versions.model) return t('jobs.admin.try.method', values);
  return t(trainedOn === 'synthetic_benchmark' ? 'jobs.admin.try.methodBenchmark' : 'jobs.admin.try.methodModel', values);
}

export function tryRows(t, a, { categoryLabel, skillName }) {
  const list = (xs) => (xs && xs.length ? xs.join(', ') : '—');
  // The classifier's trade is shown as a hint ("Maybe: …") with its meaningful words only; with none
  // the customer sees no hint, and the admin row says so
  const trade = a.category.suggested ? categoryLabel(a.category.suggested) : null;
  const fromClassifier = a.category.source === 'nb';
  const classifierWords = fromClassifier ? meaningfulWords(a.category.words) : [];
  const maybe = trade && fromClassifier ? t('jobs.hint.maybe', { trade }) : null;
  const shownTrade = maybe ? (classifierWords.length ? maybe : t('jobs.admin.try.hintHidden', { trade: maybe })) : trade;
  const category = shownTrade ?? (a.category.tie ? t('jobs.admin.try.tie', { trades: a.category.ranked.map(categoryLabel).join(', ') }) : '—');
  const city = a.city.suggested ? a.city.suggested : a.city.conflict ? t('jobs.admin.try.twoCities') : '—';
  const budget = a.budget.suggested ? `${a.budget.suggested.amount} / ${t(`wage.unit.${a.budget.suggested.unit}`)}` : '—';
  return [
    ['category', category, list(fromClassifier ? classifierWords : a.category.matched)],
    ['skills', list(a.skills.map((s) => skillName(s))), list([...new Set(a.skills.flatMap((s) => s.matched))])],
    ['taskType', a.taskType.suggested ? `${t(`jobs.task.${a.taskType.suggested}`)}${a.taskType.fromCategory ? ` ${t('jobs.admin.try.fromTrade')}` : ''}` : '—', list(a.taskType.matched)],
    ['city', city, list(a.city.matched)],
    ['day', a.when.suggested ? `${t(`jobs.admin.try.day.${a.when.suggested}`)} (${a.when.date})` : '—', list(a.when.matched)],
    ['timeSlot', a.timeSlot.suggested ? t(`booking.slot.${a.timeSlot.suggested}`) : '—', list(a.timeSlot.matched)],
    ['urgent', a.urgent.suggested ? t('jobs.admin.try.yes') : '—', list(a.urgent.matched)],
    ['budget', budget, list(a.budget.matched)],
    ['notes', list(a.notes), ''],
    ['missing', list(a.missing), ''],
  ];
}
