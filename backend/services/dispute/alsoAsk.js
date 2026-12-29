// "Did you also say this?" (Module 9): the questions of the second reader for one statement, with the live model and switch.
// It may never stop a person: whatever goes wrong here, there is simply no question. Nothing of the text goes into the log line.
import { SECOND_READER_MODEL } from '../../config/secondReader.js';
import { questionsFor } from './claims/secondReader.js';

// -> [{ kind, amount, who, words }], in most cases empty; card, found: as findClaims() got and gave them
export function alsoAsk(text, { card = null, found = [] }) {
  try {
    return questionsFor(text, { card, found, model: SECOND_READER_MODEL });
  } catch (err) {
    console.error(`the second reader failed (${err?.name ?? 'Error'}); no question is asked`);
    return [];
  }
}

// What the page reports when it sends: [{ kind, yes }], one entry for each question that the person has answered. The server makes the
// questions again itself (the same words give the same questions) and takes nothing else from the page: a kind that was not a question
// counts for nothing. A page that reports nothing (an old one) has asked nothing.
//   asked  every question that the person has answered, for a later measurement; shown to nobody
//   yes    those that he answered with Yes
export function answeredQuestions(text, { card, found, also }) {
  if (also.length === 0) return { asked: [], yes: [] };
  const questions = alsoAsk(text, { card, found }).map((q) => ({ ...q, source: 'model' }));
  const said = new Map(also.map((a) => [a.kind, a.yes]));
  return { asked: questions.filter((q) => said.has(q.kind)), yes: questions.filter((q) => said.get(q.kind) === true) };
}
