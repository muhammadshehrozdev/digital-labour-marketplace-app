// The numbers of the sealed-record evaluation.
export const DEV_SEEDS = Object.freeze({ first: 20261227, count: 10 });
export const TEST_SEEDS = Object.freeze({ first: 20300101, count: 30 }); // used once
export const seedList = ({ first, count }) => Array.from({ length: count }, (_, i) => first + i);

// Set it before a test run, { date, files }: the SHA-256 of the files in evaluate.js, fingerprint(). The test run refuses without it, and when
// one of the files is different.
export const FROZEN = null;

export const DAY = 24 * 60 * 60 * 1000;
export const HOUR = 60 * 60 * 1000;

export const SIM = Object.freeze({
  bookings: 120, customers: 40, workers: 25,
  yearStart: Date.UTC(2029, 0, 1),
  recordsFromDay: 30, // steps before this day have no entry
  bookingDays: 330, // number 1 to n-1 are made in this time; the last one is made after all the others are finished
  keyChangeDay: 182.5,
  priceShare: 0.65, secondVersion: 0.35, offerWithRequest: 0.7,
  photosMax: 3, photoDeleted: 0.05, photoLifeDays: 180,
  paymentsMax: 2, paymentConfirmed: 0.8, paymentDisputed: 0.1, // otherwise without an answer
  completed: 0.85, cancelled: 0.1, // otherwise "this work was not done", decided by an admin
  nameChanges: 3,
  otherLogMax: 2, // log entries of other kinds between two steps
  crashShare: 0.01, // second honest world
  moments: Object.freeze([0.25, 0.5, 0.75]), // honest checks after this share of the steps, and at the end
});

export const TARGETS = Object.freeze({ middleNear: 0.5, middleLater: 10 }); // the middle: near number 60 of 120, with at least 10 later ones

// the targets of the receipt experiment have exactly this many later bookings: numbers 120, 119, 117, 110 and 90. They always
// have an agreed price.
export const RECEIPTS = Object.freeze({
  later: Object.freeze([0, 1, 3, 10, 30]),
  shares: Object.freeze([0.05, 0.1, 0.2, 0.5]),
  draws: 400,
});

export const RULES = Object.freeze({ H3_SHARE: 0.2, H3_LATER: 10, H3_MIN: 0.95 });
