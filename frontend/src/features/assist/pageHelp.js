// Which page help (help.screen.<name>) belongs to a page. Admin and developer pages have
// none: they are out of scope, so the page help button is not shown there.
const EXACT = {
  '/': 'landing',
  '/login': 'login',
  '/register': 'register',
  '/help': 'helpCentre',
  '/voice-check': 'voiceCheck',
  '/onboarding/about': 'onboardingAbout',
  '/onboarding/work': 'onboardingWork',
  '/onboarding/skills': 'onboardingSkills',
  '/onboarding/proof': 'onboardingProof',
  '/onboarding/done': 'onboardingDone',
  '/worker': 'dashboard',
  '/worker/profile': 'profile',
  '/worker/profile/edit': 'profileEdit',
  '/notifications': 'notifications',
  '/find': 'find',
  '/saved': 'saved',
  '/compare': 'compare',
  // Module 4
  '/bookings': 'myBookings',
  '/worker/requests': 'requests',
  '/worker/jobs': 'myJobs',
  '/worker/reviews': 'myReviews',
  '/worker/reputation': 'myReputation',
  // Module 5
  '/worker/earnings': 'myEarnings',
  '/prices': 'priceInfo',
  // Module 6
  '/job-requests': 'myJobRequests',
  '/job-requests/new': 'describeJob',
  // Module 8
  '/check': 'checkReceipt',
  // Module 10
  '/emergency': 'emergency',
  '/safety': 'safety',
};

// Pages with an id in the address (Module 4 adds four).
const PATTERNS = [
  // Module 6: one job request, its edit page and "Workers for this job"
  [/^\/job-requests\/[^/]+\/edit$/, 'editJobRequest'],
  [/^\/job-requests\/[^/]+\/workers$/, 'jobWorkers'],
  [/^\/job-requests\/[^/]+$/, 'jobRequest'],
  // Module 5: the printable payment record (before the booking detail patterns)
  [/^\/bookings\/[^/]+\/payment-record$/, 'paymentRecord'],
  [/^\/worker\/jobs\/[^/]+\/payment-record$/, 'paymentRecord'],
  // Module 8: the work record of a booking (before the booking detail patterns)
  [/^\/bookings\/[^/]+\/record$/, 'workRecord'],
  [/^\/worker\/jobs\/[^/]+\/record$/, 'workRecord'],
  // Module 9: report a problem and one case
  [/^\/bookings\/[^/]+\/problem$/, 'reportProblem'],
  // Module 10
  [/^\/worker\/jobs\/[^/]+\/arrive$/, 'arrive'],
  [/^\/bookings\/[^/]+\/tell-admin$/, 'tellAdmin'],
  [/^\/worker\/jobs\/[^/]+\/tell-admin$/, 'tellAdmin'],
  [/^\/worker\/jobs\/[^/]+\/problem$/, 'reportProblem'],
  [/^\/bookings\/[^/]+\/cases\/[^/]+$/, 'casePage'],
  [/^\/worker\/jobs\/[^/]+\/cases\/[^/]+$/, 'casePage'],
  [/^\/workers\/[^/]+\/request$/, 'requestWorker'],
  [/^\/workers\/[^/]+$/, 'workerProfile'],
  [/^\/bookings\/[^/]+\/rate$/, 'rateWork'],
  [/^\/bookings\/[^/]+$/, 'bookingDetail'],
  [/^\/worker\/jobs\/[^/]+$/, 'bookingDetail'],
];

// Module 6: the request page with ?job=<id> has no area or description to write: its own page help.
const WITH_JOB = 'requestWithJob';

export const PAGE_HELP_NAMES = [...new Set([...Object.values(EXACT), ...PATTERNS.map(([, name]) => name), WITH_JOB])];

export function pageHelpName(pathname, search = '') {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (EXACT[path]) return EXACT[path];
  const name = PATTERNS.find(([pattern]) => pattern.test(path))?.[1] ?? null;
  return name === 'requestWorker' && new URLSearchParams(search).has('job') ? WITH_JOB : name;
}
