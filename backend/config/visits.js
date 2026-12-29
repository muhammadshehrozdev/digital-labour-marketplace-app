// Module 10: the numbers and words of the check-in. PROVISIONAL;
// nothing else in the code repeats a number. How many tries a code has stands with the code (services/visits/code.js), and the rule for
// "near" in config/placeRule.js: both were frozen before the simulation's test run.
export const VISITS = Object.freeze({
  REQUIRED_FOR_NEW: true, // a booking accepted from now on needs an arrival before the worker's "Work done"; false = the emergency switch
  NEW_CODES_PER_DAY: 5, // "Make a new code"
  MAX_DAYS: 60, // days with an arrival, per booking
  OPEN_DAY_HOURS: 16, // a day that was not ended counts as going on this long (work over midnight)
  LATE_MINUTES: 10, // more than this between the press and the sending: the page shows both times
  PHONE_TIME_MAX_HOURS: 72, // an arrival can wait in the phone this long
  PLACE_KEEP_DAYS: 7, // after the planned day and the last arrival the saved place is deleted, also when the job is still open
  SAVED_RADIUS_MAX: 1000, // metres: a customer's reading that is less sure than this is refused
  CHECKLISTS_PER_DAY: 10, // the safety list can be sent again
  REPORT_DAYS_AFTER_CLOSE: 14,
  MAX_OPEN_REPORTS: 3, // per person and booking
  REPORT_TEXT_MAX: 300,
  REPLY_NOTE_MAX: 300,
});

// How an arrival is known. Only something that the customer gives can confirm it.
export const PROOFS = Object.freeze(['code', 'customer', 'place', 'word']);
export const PROVEN = Object.freeze(['code', 'customer']);
export const NO_CODE_REASONS = Object.freeze(['nobody_home', 'refuses', 'phone_off', 'other']);
export const CODE_DID_NOT_FIT = 'code_did_not_fit'; // written by the server: an arrival that waited in the phone, whose code was used or changed
export const PLACE_RESULTS = Object.freeze(['near', 'far', 'unclear', 'no_saved_place', 'no_reading']);
export const READING_PROBLEMS = Object.freeze(['denied', 'failed', 'skipped']);

export const REPORT_KINDS = Object.freeze(['injury', 'danger', 'threat', 'other']);
export const REPORT_STATUSES = Object.freeze(['open', 'seen', 'closed']);
export const REPORT_REPLIES = Object.freeze(['contacted', 'noted', 'use_case', 'other']);
