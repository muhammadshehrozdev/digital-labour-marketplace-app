// One question per screen (Module 9): used to report a problem and to answer one. "Back" is always possible and nothing is lost on the way.
//   report:  what is it about -> what happened (one card) -> own words -> did we understand you right? -> send
//   answer:  do you agree     -> what happened (one card) -> own words -> did we understand you right? -> send
// Between the words and "did we understand you right?" there is one more step for each question of the website, "did you also say this?",
// only when the server sent one. Without a Yes nothing is added.
// "This is right" needs no card. In a behaviour case the answering person is asked only for his own words: he does not see the report.
// The server looks for the sentences (POST /api/cases/understand, nothing is stored); without words it is not asked at all.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Lock, Send, Siren } from 'lucide-react';
import API from '../../api';
import { Alert, Button, ConfirmDialog, RadioCardGroup, TextArea } from '../../components/ui';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { useT } from '../../i18n';
import { apiError, apiFieldErrors } from '../../utils/apiErrors';
import { tipText } from '../wage/wageLogic';
import AlsoStep from './AlsoStep';
import { ClaimLines } from './CaseParts';
import { CONTRARY, CLAIM_ICONS, KIND_ICONS, OTHER, STANCE_ICONS, kindText, mergeClaims, plainClaim, questionKey, withReplies } from './caseText';
import ClaimsStep from './ClaimsStep';
import styles from './Cases.module.css';

const NO_EDITS = { removed: [], added: [] };

// kinds: the kinds to choose from, or null when `kind` is fixed; cards: kind -> claims (GET /api/meta/cases); onSend(body): rejects when it fails
// voiceInstead: the way out for a person who does not write, where words are the only answer; shown as long as nothing is typed
export default function CaseFlow({ bookingId, viewer, kinds = null, kind: fixedKind = null, answering = false, cards, values, textMax = 500, sent = false, focusFirst = false, voiceInstead = null, onSend, onCancel, children }) {
  const { t, te } = useT();
  const [kind, setKind] = useState(fixedKind);
  const [stance, setStance] = useState(null);
  const [card, setCard] = useState(null);
  const [text, setText] = useState('');
  const [words, setWords] = useState([]); // what the word lists found
  const [questions, setQuestions] = useState([]); // "did you also say this?"
  const [replies, setReplies] = useState({}); // questionKey -> 'yes' | 'no'
  const [asked, setAsked] = useState(null); // for which kind, card and words these are
  const [edits, setEdits] = useState(NO_EDITS);
  const [step, setStep] = useState(0);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const behaviour = kind === 'behaviour';
  const found = withReplies(words, questions, replies);
  const claims = mergeClaims(found, edits);
  const cardValue = card === OTHER ? null : card;

  const steps = [
    !fixedKind && 'about', answering && !behaviour && 'stance', stance !== 'agree' && !(answering && behaviour) && 'what', 'words', ...questions.map((_, i) => `also:${i}`),
    (text.trim() || cardValue || claims.length > 0) && 'understood', 'send',
  ].filter(Boolean);
  const name = steps[step];
  const question = name.startsWith('also:') ? questions[Number(name.slice(5))] : null;
  const heading = useRef(null);
  const first = useRef(!focusFirst);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    heading.current?.focus();
  }, [step]);

  const dirty = !sent && Boolean(text.trim() || card || stance || (!fixedKind && kind));
  const guard = useUnsavedChanges(dirty);
  const go = (to) => { setError(null); setStep(to); };

  const chooseKind = (value) => {
    if (value === kind) return;
    setKind(value);
    setCard(null); // the old card belongs to the old kind
    setEdits(NO_EDITS);
  };
  // "This is right" needs no card: one that was chosen before belongs to "I do not agree"
  const chooseStance = (value) => {
    if (value === stance) return;
    setStance(value);
    if (value === 'agree') { setCard(null); setEdits(NO_EDITS); }
  };
  const chooseCard = (value) => {
    setCard(value);
    setEdits(({ removed, added }) => ({ removed: removed.filter((r) => r.kind !== value), added }));
  };

  // the words -> the sentences. Nothing is asked twice for the same words.
  const understand = async () => {
    const own = text.trim();
    if (!own && !cardValue && !stance && edits.added.length === 0) { setError({ code: 'CASE_EMPTY' }); return; }
    const key = JSON.stringify([kind, cardValue, own]);
    if (key !== asked) {
      let also = [];
      if (own) {
        setBusy(true);
        setError(null);
        try {
          const { data } = await API.post('/cases/understand', { bookingId, kind, card: cardValue, text: own });
          setWords(data.claims);
          also = (data.also ?? []).filter((q) => !edits.added.some((a) => a.kind === q.kind || a.kind === CONTRARY[q.kind])); // what he has added himself is not asked, and not its contrary
        } catch (err) {
          setError(apiFieldErrors(err).text ?? apiError(err));
          return;
        } finally {
          setBusy(false);
        }
      } else setWords(cardValue ? [{ kind: cardValue, amount: null, who: null, words: [], source: 'card' }] : []);
      setQuestions(also);
      setReplies((old) => Object.fromEntries(also.map(questionKey).filter((k) => old[k]).map((k) => [k, old[k]]))); // an answer to a question that no longer comes is forgotten
      setAsked(key);
    }
    go(step + 1);
  };
  const next = () => {
    if (name === 'about' && !kind) setError('cases.step.choose');
    else if (name === 'what' && !card) setError('cases.step.choose');
    else if (name === 'words') understand();
    else if (question && !replies[questionKey(question)]) setError('cases.step.choose');
    else go(step + 1);
  };
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSend({ ...(answering ? { stance } : { kind }), card: cardValue, text: text.trim(), claims: claims.map(plainClaim), ...(questions.length > 0 ? { also: questions.map((q) => ({ kind: q.kind, yes: replies[questionKey(q)] === 'yes' })) } : {}) });
    } catch (err) {
      setError(apiFieldErrors(err).text ?? apiError(err));
      setBusy(false);
    }
  };
  // Yes: also when he had taken this sentence out of the list before. No: it leaves the list, with an amount that he wrote for it.
  const reply = (q, value) => {
    setError(null);
    setReplies((old) => ({ ...old, [questionKey(q)]: value }));
    setEdits(({ removed, added }) => (value === 'yes' ? { removed: removed.filter((r) => r.kind !== q.kind), added } : { removed, added: added.filter((a) => a.kind !== q.kind) }));
  };
  // "I did not say this" at a sentence that came from a question is the same answer as No there
  const takeOut = (c) => {
    setEdits(({ removed, added }) => ({ removed: [...removed, ...found.filter((f) => f.kind === c.kind).map(plainClaim)], added: added.filter((a) => a.kind !== c.kind) }));
    setReplies((old) => ({ ...old, ...Object.fromEntries(questions.filter((q) => q.kind === c.kind).map((q) => [questionKey(q), 'no'])) }));
  };
  const setClaim = (c) => setEdits(({ removed, added }) => ({ removed, added: [...added.filter((a) => a.kind !== c.kind), c] }));

  // the cards of this kind first; a sentence about behaviour only where nobody else reads it
  const addable = kind ? [...new Set([...cards[kind], ...Object.keys(values)])].filter((k) => k !== 'behaviour' || behaviour) : [];
  const readers = answering && behaviour ? 'cases.whoReadsReply' : behaviour ? 'cases.whoReadsBehaviour' : 'cases.whoReads';
  const title = { about: 'cases.step.about', stance: 'cases.answer.lead', what: 'cases.step.what', words: 'cases.step.words', understood: 'cases.step.understood', send: 'cases.step.send' }[name] ?? 'cases.also.title';
  const cardOptions = kind ? [...cards[kind], OTHER].map((k) => ({ value: k, title: t(`cases.claim.${k}`), icon: CLAIM_ICONS[k] })) : [];

  return (
    <section className={`${styles.section} ${styles.flow}`} aria-labelledby="flow-title" data-testid="case-flow" data-step={name}>
      <p className={styles.muted}>{t('cases.step.number', { n: step + 1, all: steps.length })}</p>
      <h2 id="flow-title" ref={heading} tabIndex={-1} className={styles.title}>{t(title)}</h2>
      {behaviour && name !== 'about' && !answering && <p className={styles.urgent}><Siren size={20} aria-hidden="true" /> {tipText(t, 'worker', 'emergency')}</p>}
      {children}
      {name === 'about' && (
        <RadioCardGroup legend={<span className="visually-hidden">{t(title)}</span>} name="case-kind" value={kind} onChange={chooseKind} error={error} assist="cases.kind" listen="caseKind"
          options={kinds.map((k) => ({ value: k, title: kindText(t, k), icon: KIND_ICONS[k] }))} />
      )}
      {name === 'stance' && (
        <RadioCardGroup legend={<span className="visually-hidden">{t(title)}</span>} name="case-stance" value={stance} onChange={chooseStance} assist="cases.stance" listen="caseStance"
          options={['agree', 'disagree'].map((s) => ({ value: s, title: t(`cases.answer.${s}`), icon: STANCE_ICONS[s] }))} />
      )}
      {name === 'what' && (
        <RadioCardGroup legend={<span className="visually-hidden">{t(title)}</span>} name="case-card" value={card} onChange={chooseCard} error={error} assist="cases.card" listen="caseCard" options={cardOptions} />
      )}
      {name === 'words' && (
        <>
          <TextArea label={t(title)} hint={t('cases.step.wordsHint')} maxLength={textMax} rows={5} urdu value={text} onChange={(e) => setText(e.target.value)} error={error} assist="cases.words" />
          <p className={styles.notice}><Lock size={18} aria-hidden="true" /> {t(readers)}</p>
          {!text.trim() && voiceInstead}
        </>
      )}
      {question && <AlsoStep key={name} question={question} name={`case-${name.replace(':', '-')}`} value={replies[questionKey(question)] ?? null} onChange={(value) => reply(question, value)} error={error} />}
      {name === 'understood' && <ClaimsStep claims={claims} values={values} addable={addable} onRemove={takeOut} onSet={setClaim} />}
      {name === 'send' && (
        <>
          {!fixedKind && <p className={styles.strong}>{kindText(t, kind)}</p>}
          {stance && <p className={styles.strong}>{t(`cases.answer.${stance}`)}</p>}
          {claims.length > 0 && <ClaimLines claims={claims} />}
          {text.trim() && <p className={styles.words} dir="auto">{text.trim()}</p>}
          <p className={styles.notice}><Lock size={18} aria-hidden="true" /> {t(readers)}</p>
          {error && <Alert tone="danger">{te(error)}</Alert>}
        </>
      )}
      <p className="visually-hidden" role="status">{busy && name === 'words' ? t('cases.looking') : ''}</p>
      <div className={styles.actions}>
        {(step > 0 || onCancel) && <Button variant="secondary" icon={ArrowLeft} onClick={() => (step > 0 ? go(step - 1) : onCancel())}>{t('common.back')}</Button>}
        {name === 'send'
          ? <Button size="lg" icon={Send} loading={busy} onClick={send} data-viewer={viewer}>{t('cases.send')}</Button>
          : <Button icon={ArrowRight} loading={busy} onClick={next}>{t('cases.step.next')}</Button>}
      </div>
      <ConfirmDialog open={guard.blocked} title={t('editor.unsavedTitle')} message={t('cases.leaveAsk')} confirmLabel={t('editor.leave')} cancelLabel={t('editor.stay')} tone="danger" onConfirm={guard.leave} onCancel={guard.stay} />
    </section>
  );
}
