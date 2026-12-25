// Module 6 (the re-check rule): what happens to the form when the customer's words are checked (again).
// PURE: plain data in, plain data out (unit tested in src/test/module6.test.jsx).
//
//   - A field the person has NOT touched always shows the newest suggestion (also "nothing" when the new words
//     suggest nothing for it).
//   - A field the person HAS touched keeps the person's value. When the new suggestion is different and not empty,
//     it is offered: "New suggestion: X — use it?" (offers[field]).
//   - Skills follow the final trade: untouched skills = the suggested skills of that trade (at most maxSkills);
//     touched skills keep only the ones of that trade (the others are listed in removedSkills, so the screen can
//     say so).
// Every suggestion is the analyzer's (POST /api/job-requests/analyze); nothing here guesses.
//
// The classifier's trade (category.source "nb": the word lists found no trade, or two equally) is a
// HINT, not a suggestion: it is never pre-selected and never offered; the screen shows it as "Maybe: …" with a
// "Choose this" button. Its skills and a kind of work that is only the trade's default follow it only after the person
// chose that trade. Only the screen changes; the analyzer's answer and the stored analysis are as before.
// The hint shows only the meaningful words (displayWords.js); with none left there is no hint at all, and the
// classifier's trade is then treated exactly like "nothing suggested".
import { meaningfulWords } from './displayWords';

export const SUGGESTED_FIELDS = Object.freeze(['category', 'skills', 'taskType', 'city', 'day', 'timeSlot', 'urgent', 'budget']);

const NO_BUDGET = Object.freeze({ amount: '', unit: null });

// The classifier's trade (never pre-selected), or null when the trade came from the word lists or there is none.
export const classifierTradeOf = (analysis) => (analysis?.category?.source === 'nb' ? analysis.category.suggested ?? null : null);

// The words that led the classifier to its trade, without everyday filler words.
export const hintWords = (analysis) => (classifierTradeOf(analysis) ? meaningfulWords(analysis.category.words) : []);

// The trade shown as a hint ("Maybe: …"): the classifier's trade with at least one meaningful word; otherwise null.
export const hintTradeOf = (analysis) => (hintWords(analysis).length ? classifierTradeOf(analysis) : null);

// The analyzer's answer in the form's shape. formatAmount turns 15000 into what the rupees box shows ("15,000").
// A hint trade is not part of it, nor is the kind of work that only came from that trade.
export function suggestionsOf(analysis, { formatAmount = String } = {}) {
  const day = analysis?.when?.suggested ?? null;
  const budget = analysis?.budget?.suggested ?? null;
  const classifier = classifierTradeOf(analysis);
  return {
    category: classifier ? null : analysis?.category?.suggested ?? null,
    taskType: classifier && analysis?.taskType?.fromCategory ? null : analysis?.taskType?.suggested ?? null,
    city: analysis?.city?.suggested ?? '',
    day: day === 'today' || day === 'tomorrow' ? { day, date: '' } : day ? { day: 'pick', date: analysis.when.date ?? '' } : { day: 'none', date: '' },
    timeSlot: analysis?.timeSlot?.suggested ?? null,
    urgent: analysis?.urgent?.suggested === true, // false = "no urgency word found", never a suggestion of "not urgent"
    budget: budget ? { amount: formatAmount(String(budget.amount)), unit: budget.unit } : { ...NO_BUDGET },
  };
}

// The suggested skills of one trade, in the analyzer's order, at most `max`.
export const suggestedSkills = (analysis, category, max = 5) => (category
  ? (analysis?.skills ?? []).filter((s) => s.category === category).map((s) => s.skillId).slice(0, max)
  : []);

const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

export function isEmptyValue(field, v) {
  if (field === 'day') return v.day === 'none';
  if (field === 'budget') return !v.amount && !v.unit;
  if (field === 'skills') return v.length === 0;
  if (field === 'urgent') return v !== true;
  if (field === 'city') return !String(v ?? '').trim();
  return v === null || v === undefined;
}

export function sameValue(field, a, b) {
  if (field === 'day') return a.day === b.day && (a.day !== 'pick' || a.date === b.date);
  if (field === 'budget') return (a.amount ?? '') === (b.amount ?? '') && (a.unit ?? null) === (b.unit ?? null);
  if (field === 'skills') return sameSet(a, b);
  if (field === 'city') return String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
  return a === b;
}

// The form's value of one field (the day is two keys: day and date).
export const valueOf = (form, field) => (field === 'day' ? { day: form.day, date: form.date } : form[field]);

// True when the form's trade is the hint's trade, the kind of work is untouched and the analyzer's kind of work was only
// that trade's default (then choosing the trade also chooses it).
export const followsHintDefault = (analysis, category, touched) => {
  const hint = hintTradeOf(analysis);
  return Boolean(hint && category === hint && !touched.has('taskType') && analysis.taskType?.fromCategory && analysis.taskType.suggested);
};

// form: the current form; touched: a Set of field names the person changed; analysis: the analyzer's answer.
// options.skillCategory(skillId) -> the skill's trade (from the taxonomy), for touched skills.
export function mergeSuggestions(form, touched, analysis, { maxSkills = 5, skillCategory = () => null, formatAmount = String } = {}) {
  const s = suggestionsOf(analysis, { formatAmount });
  const next = { ...form };
  const offers = {};
  for (const field of ['category', 'taskType', 'city', 'day', 'timeSlot', 'urgent', 'budget']) {
    const value = s[field];
    if (!touched.has(field)) {
      if (field === 'day') Object.assign(next, value);
      else next[field] = value;
    } else if (!isEmptyValue(field, value) && !sameValue(field, value, valueOf(form, field))) {
      offers[field] = value;
    }
  }
  // Once the person chose the hint's trade, its usual kind of work applies as the old pre-selection did
  if (followsHintDefault(analysis, next.category, touched)) next.taskType = analysis.taskType.suggested;
  const skills = suggestedSkills(analysis, next.category, maxSkills);
  let removedSkills = [];
  if (!touched.has('skills')) {
    next.skills = skills;
  } else {
    next.skills = form.skills.filter((id) => skillCategory(id) === next.category);
    removedSkills = form.skills.filter((id) => !next.skills.includes(id));
    if (skills.length && !sameSet(skills, next.skills)) offers.skills = skills;
  }
  return { form: next, offers, removedSkills };
}

// "Use it": the field takes the offered suggestion and follows the suggestions again (it counts as untouched).
// Taking a TRADE keeps the rule that skills follow the trade: untouched skills become the
// suggested skills of the new trade; touched skills keep only the ones of that trade (removedSkills says which went),
// and an older skills offer is replaced by the suggested skills of the new trade.
export function takeOffer(form, touched, offers, field, { analysis = null, skillCategory = () => null, maxSkills = 5 } = {}) {
  if (!(field in offers)) return { form, touched, offers, removedSkills: [] };
  const value = offers[field];
  let next = field === 'day' ? { ...form, ...value } : { ...form, [field]: value };
  const nextTouched = new Set(touched);
  nextTouched.delete(field);
  const { [field]: _used, ...rest } = offers;
  let removedSkills = [];
  if (field === 'category' && value !== form.category) {
    const suggested = suggestedSkills(analysis, value, maxSkills);
    delete rest.skills;
    if (!touched.has('skills')) {
      next = { ...next, skills: suggested };
      removedSkills = form.skills.filter((id) => !suggested.includes(id));
    } else {
      const kept = form.skills.filter((id) => skillCategory(id) === value);
      removedSkills = form.skills.filter((id) => !kept.includes(id));
      next = { ...next, skills: kept };
      if (suggested.length && !sameSet(suggested, kept)) rest.skills = suggested;
    }
  }
  return { form: next, touched: nextTouched, offers: rest, removedSkills };
}

// The words to show next to a field when its value IS the suggestion ("Suggested from your words: ac, service").
// Returns null when the value is not the suggestion (the person chose something else) or nothing was suggested.
export function suggestionWords(field, form, analysis, { formatAmount = String } = {}) {
  if (!analysis || field === 'skills') return null;
  // A trade from the classifier (source "nb") has no matched list; its words are the
  // ones of the person's text that pushed its decision (category.words). Shown once the person chose it.
  if (field === 'category' && classifierTradeOf(analysis)) {
    const hint = hintTradeOf(analysis);
    return hint && form.category === hint ? { fromCategory: false, words: hintWords(analysis) } : null;
  }
  // "usual for this trade" is true only while the trade is still the analyzer's
  if (field === 'taskType' && analysis.taskType?.fromCategory) {
    const usual = analysis.taskType.suggested;
    const trade = classifierTradeOf(analysis) ? hintTradeOf(analysis) : analysis.category?.suggested;
    return usual && form.taskType === usual && form.category && form.category === trade ? { fromCategory: true, words: [] } : null;
  }
  const s = suggestionsOf(analysis, { formatAmount });
  if (isEmptyValue(field, s[field]) || !sameValue(field, s[field], valueOf(form, field))) return null;
  const words = {
    category: analysis.category?.matched,
    taskType: analysis.taskType?.matched,
    city: analysis.city?.matched,
    day: analysis.when?.matched,
    timeSlot: analysis.timeSlot?.matched,
    urgent: analysis.urgent?.matched,
    budget: analysis.budget?.matched,
  }[field] ?? [];
  return { fromCategory: false, words };
}

