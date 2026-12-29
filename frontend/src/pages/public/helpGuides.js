// The guides of the Help centre: [id, picture, where its texts are]. `title` and `steps` are texts; the steps are divided by "|"
// (a list cannot be read by t(): src/test/help-guides.test.js checks every guide in every language).
export const DEFAULT_BASE = 'appx.help.guides';
export const GROUPS = [
  { role: 'worker', guides: [['profile', 'step-work'], ['proof', 'step-proof'], ['identity', 'step-about'], ['jobs', 'all-done', 'booking.guides'], ['reputation', 'step-done', 'booking.guides'], ['arrived', 'step-about', 'visits.guides'], ['appearHigher', 'compare', 'jobs.guides']] },
  { role: 'customer', guides: [['find', 'empty-search'], ['badges', 'compare'], ['request', 'saved', 'booking.guides'], ['code', 'step-done', 'visits.guides'], ['describeJob', 'step-skills', 'jobs.guides'], ['workerOrder', 'compare', 'jobs.guides']] },
  // Listen, speak, see (their texts are in help.centre.guides, the part of the dictionaries).
  // Module 4 guides (worker: jobs, reputation; customer: request) are in booking.guides.
  // Module 9: three guides about a problem are in cases.guides.
  // Module 6: "Describe a job" (customer) is in jobs.guides; Module 7: the two guides about the order too.
  // Module 8: the work record, photos and the receipt are for both people.
  { role: 'everyone', guides: [['emergency', 'compare', 'visits.guides'], ['reportProblem', 'step-about', 'cases.guides'], ['answerProblem', 'saved', 'cases.guides'], ['adminSees', 'compare', 'cases.guides'], ['record', 'step-proof', 'record.guides'], ['photos', 'step-work', 'record.guides'], ['receipt', 'saved', 'record.guides'], ['sound', 'all-done', 'help.centre.guides'], ['voiceTyping', 'step-skills', 'help.centre.guides'], ['display', 'all-done'], ['install', 'offline']] },
];
