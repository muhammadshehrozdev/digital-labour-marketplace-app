// Module 6: the one entry point of the job analyzer. PURE. The live API and the evaluation scripts import THIS file,
// so both run exactly the same code.
//
//   analyzeJob(text, { now, method = 'rules', model = null, options })
//     (the default is the rules, the only method without a model. The live API's method and model are
//     chosen in live.js: analyzeLive.)
//     rules   the rule-based word lists (services/jobAnalyzer/rules.js)
//     nb      the trade from the naive Bayes classifier; everything else as the hybrid
//     hybrid  the trade from the rules when they give one (not null, no tie); otherwise the
//             classifier's top label (category.source says which). Skills, task type, city, day, time, urgency and
//             budget always come from the rules; when the trade came from the classifier, only the rules' skills of
//             that trade are kept, the task type's trade default uses that trade, and the notes
//             category_tie / no_trade_words are removed.
//     hybrid_gated  exactly hybrid, but the classifier is called
//             with its reject option minEvidence = δ (default NB_MIN_EVIDENCE, config/jobAnalyzer.js): it suggests a
//             trade only when the text has a content word for it (naiveBayes.js). A rejected suggestion is the
//             "no trade" output below. Without a number for δ the method refuses to run (never silently ungated).
//     no trade from the classifier (its top class is "none", or no
//             word of the text is in its vocabulary): nb and hybrid give the rules' "no trade" output for the text
//             (the notes no_trade_words / category_tie stay, `missing` includes category, category.source null), with
//             the method's name and model id. For nb when the rules DID find a trade: the trade, its skills and the
//             task type's trade default are left out (the rules' notes stay).
// The output has the same shape for every method. Nothing is saved.
import { METHOD_NAMES, METHODS, NB_MIN_EVIDENCE } from '../../config/jobAnalyzer.js';
import { analyzeRules, DEFAULT_OPTIONS, findTaskType, missingFields } from './rules.js';
import { predict } from './naiveBayes.js';
import { jobTokens } from './tokens.js';

const CATEGORY_NOTES = new Set(['category_tie', 'no_trade_words']);

export function analyzeJob(text, { now, method = 'rules', model = null, options = {}, minEvidence = NB_MIN_EVIDENCE } = {}) {
  if (!METHODS.includes(method)) throw new Error(`Unknown job analyzer method "${method}"`);
  const gated = method === 'hybrid_gated';
  if (gated && !Number.isFinite(minEvidence)) throw new Error('The method "hybrid_gated" needs δ (NB_MIN_EVIDENCE) as a number');
  const rules = analyzeRules(text, { now, options });
  if (method === 'rules') return rules;
  if (!model) throw new Error(`The method "${method}" needs a trained model`);
  if (model.label !== 'category') throw new Error('The job analyzer needs a category model');

  const named = { method, methodName: METHOD_NAMES[method], versions: { ...rules.versions, model: model.modelId } };
  const fromRules = (method === 'hybrid' || gated) && rules.category.suggested !== null;
  if (fromRules) return { ...rules, ...named };

  const nb = gated ? predict(model, text, { minEvidence }) : predict(model, text);
  const category = nb.suggested;
  if (category === null && rules.category.suggested === null) return { ...rules, ...named };
  const skills = rules.skills.filter((s) => s.category === category);
  const merged = { ...DEFAULT_OPTIONS, ...options };
  const tokens = jobTokens(typeof text === 'string' ? text : '', { variants: merged.variants });
  return {
    ...rules,
    ...named,
    category: { suggested: category, tie: false, ranked: category ? nb.ranked : [], matched: [], source: category ? 'nb' : null, words: category ? nb.words : [] },
    skills,
    taskType: findTaskType(tokens, category, skills, merged),
    notes: category ? rules.notes.filter((n) => !CATEGORY_NOTES.has(n)) : rules.notes,
    missing: missingFields(category, rules.city.suggested),
  };
}
