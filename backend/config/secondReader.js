// Module 9: the second reader. After the word lists have read a person's words, a small model that the team trained itself looks
// for claims that they missed, and the website asks: "Did you also say this?" Only a "Yes" of the person puts a claim into the case.
// The live method stays the word lists (LIVE_CLAIM_METHOD in claims.js).
export const SECOND_READER = Object.freeze({
  ON: true, // the switch: false = no question is ever asked
  MAX_QUESTIONS: 2, // for one statement
  MIN_KNOWN_WORDS: 3, // "hi" or "hello bhai" says too little to ask about
  NEVER: Object.freeze(['behaviour']), // the website never puts an accusation into somebody's mouth
});

// The model is a JavaScript file, so that the deployment packs it like code (as jobModel.generated.js). Written by
// `npm run claims:train-second-reader`, never by hand. When it is not usable nobody is asked anything, and everything else works.
export { default as SECOND_READER_MODEL } from './claimModel.generated.js';
