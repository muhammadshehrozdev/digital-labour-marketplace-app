// The code at the door (Module 10): four digits that the customer's page shows and the worker writes. PURE: the random number comes from the
// caller (crypto.randomInt on the website). Who may try, how often, and when a new code is made: services/visits/rules.js and visits.js.
export const CODE_TRIES = 5; // then the customer must make a new code; the worker can always go on without one

const DIGITS = 4;
const isCode = (value) => typeof value === 'string' && /^\d{4}$/.test(value);

// randomInt(from, to): a whole number, `to` not included.
export const newCode = (randomInt) => String(randomInt(0, 10 ** DIGITS)).padStart(DIGITS, '0');

export const sameCode = (given, wanted) => isCode(given) && isCode(wanted) && given === wanted;
