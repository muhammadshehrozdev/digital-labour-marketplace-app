// The parts of the admin's case page (Module 9): the claim table, the words of both people, the questions, the correction, the decision.
import { useState } from 'react';
import { Gavel, Info, ListPlus, MessageCircleQuestion, PencilLine, Send } from 'lucide-react';
import API from '../../api';
import { Alert, Badge, Button, DataTable, Dialog, MaskedField, RadioCardGroup, Select, TextArea, useToast } from '../../components/ui';
import { useT } from '../../i18n';
import { apiError, apiFieldErrors } from '../../utils/apiErrors';
import TemplatePicker from '../admin/TemplatePicker';
import { markMatches } from '../skills/skillsText';
import { amountOf } from '../wage/wageLogic';
import { RESULT_LOOK, agreedFor, isStale, reasonText, whoWord } from './adminText';
import { byVoice, claimText, plainClaim } from './caseText';
import ClaimsStep from './ClaimsStep';
import { recordingUrl } from './recorder';
import { useMoney } from './useMoney';
import { PlayButton } from './VoiceBox';
import styles from './Cases.module.css';

const AMOUNT_MAX = 5000000;
const PEOPLE = ['customer', 'worker'];

export function ClaimTable({ sheet, day }) {
  const { t } = useT();
  const money = useMoney();
  const wordsOf = (c) => {
    if (c.words.length) return c.words.map((w, i) => <span key={i}>{i > 0 && ' … '}<span dir="auto">“{w}”</span></span>);
    return t(c.source === 'admin' ? 'cases.admin.table.byAdmin' : c.source === 'person' ? 'cases.admin.table.byHand' : 'cases.admin.table.noWords');
  };
  const columns = [
    { key: 'who', header: t('cases.admin.table.who'), render: (c) => <span className={styles.who}>{whoWord(t, c.by)}</span> },
    { key: 'claim', header: t('cases.admin.table.claim'), minWidth: '9rem', render: (c) => <strong>{claimText(t, money, c, c.by)}</strong>, sub: (c) => (c.source === 'model' ? t('cases.admin.table.asked') : c.confirmed ? null : t('cases.admin.table.notConfirmed')) },
    { key: 'words', header: t('cases.admin.table.words'), minWidth: '7rem', render: wordsOf },
    { key: 'agreed', header: t('cases.admin.table.agreed'), minWidth: '7rem', render: (c) => agreedFor(t, money, c.kind, { known: sheet.known, day }) },
    { key: 'record', header: t('cases.admin.table.record'), minWidth: '11rem', render: (c) => reasonText(t, money, c, sheet.known) },
    { key: 'result', header: t('cases.admin.table.result'), minWidth: '8rem', render: (c) => { const look = RESULT_LOOK[c.result]; return <span className={styles.result}><Badge tone={look.tone} icon={look.icon}>{t(`cases.admin.result.${c.result}`)}</Badge></span>; } },
  ];
  const title = t('cases.admin.table.title');
  const takenOut = sheet.takenOut.map((c) => claimText(t, money, c, c.by)).join(', ');
  return (
    <section className={styles.section} aria-labelledby="claims-title">
      <h2 id="claims-title" className={styles.title}>{title}</h2>
      <p className={styles.notice}><Info size={18} aria-hidden="true" /> {t('cases.admin.table.help')}</p>
      <DataTable caption={title} columns={columns} rows={sheet.claims} rowKey={(c) => `${c.by}:${c.kind}`} empty={<p className={styles.plain}>{t('cases.admin.nobody')}</p>} />
      {takenOut && <p className={styles.muted}>{t('cases.admin.table.takenOut', { list: takenOut })}</p>}
    </section>
  );
}

// A recording is loaded only after a press, because every listening is written to the audit log.
export function AdminRecording({ caseId, recording }) {
  const { t } = useT();
  if (!recording) return null;
  const line = <p className={styles.strong}>{t('cases.admin.recording.line', { seconds: recording.seconds })}</p>;
  if (recording.status !== 'kept') return <div>{line}<p className={styles.muted}>{t('cases.admin.recording.gone')}</p></div>;
  return (
    <div className={styles.voice}>
      {line}
      <p className={styles.muted}>{t(recording.canHear ? 'cases.admin.recording.logged' : 'cases.admin.recording.closed')}</p>
      {recording.canHear && <div className={styles.actions}><PlayButton url={recordingUrl(caseId, recording._id)}>{t('cases.admin.recording.listen')}</PlayButton></div>}
    </div>
  );
}

// no words, no card: the voice alone, or a recording that has not arrived yet
const voiceLine = (t, part) => byVoice(part) && <p className={styles.muted}>{t(part.recording ? 'cases.admin.words.voiceOnly' : 'cases.admin.words.voiceMissing')}</p>;

function Correct({ c, by, part, options, onClose, onDone, onStale }) {
  const { t, te } = useT();
  const toast = useToast();
  const [list, setList] = useState(part.corrected ?? part.claims);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const who = whoWord(t, by);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await API.patch(`/admin/cases/${c._id}/claims`, { by, claims: list.map(plainClaim), version: c.version });
      toast.show({ tone: 'success', title: t('cases.admin.correct.saved') });
      onDone(data);
    } catch (err) {
      if (isStale(err)) await onStale();
      setError(apiError(err));
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} size="lg" title={t('cases.admin.correct.title', { who })} footer={<><Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button><Button loading={busy} onClick={save}>{t('cases.admin.correct.save')}</Button></>}>
      <div className={styles.dialogBody}>
        <ClaimsStep speaker={by} claims={list} values={options.claims} addable={[...new Set([...c.cards, ...Object.keys(options.claims)])]}
          onRemove={(x) => setList(list.filter((y) => y.kind !== x.kind))} onSet={(x) => setList([...list.filter((y) => y.kind !== x.kind), x])} />
        {error && <Alert tone="danger">{te(error)}</Alert>}
      </div>
    </Dialog>
  );
}

// The whole words of both people, with everything marked that a sentence came from.
export function WordsOfBoth({ c, options, onDone, onStale }) {
  const { t, formatDate } = useT();
  const [correcting, setCorrecting] = useState(null);
  const other = c.openedBy === 'customer' ? 'worker' : 'customer';
  return (
    <section className={styles.section} aria-labelledby="words-title">
      <h2 id="words-title" className={styles.title}>{t('cases.admin.words.title')}</h2>
      {[[c.openedBy, c.statement], [other, c.answer]].map(([by, part]) => {
        const who = whoWord(t, by);
        if (!part) return <p key={by} className={styles.notice}>{t('cases.admin.words.noAnswer', { who, date: formatDate(c.answerDueAt) })}</p>;
        const words = (part.corrected ?? part.claims).flatMap((x) => x.words);
        return (
          <div key={by} className={styles.question}>
            <h3 className={styles.strong}>{t('cases.admin.words.of', { who })}</h3>
            <p className={styles.muted}>{[part.stance && t(`cases.answer.${part.stance}`), part.card && t('cases.admin.words.card', { card: t(`cases.claim.${part.card}`) }), formatDate(part.at)].filter(Boolean).join(' · ')}</p>
            {part.text ? <p className={styles.words} dir="auto">{markMatches(part.text, words).map((p, i) => (p.match ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</p> : voiceLine(t, part) || <p className={styles.muted}>{t('cases.admin.words.none')}</p>}
            <AdminRecording caseId={c._id} recording={part.recording} />
            {c.status === 'open' && options && <div className={styles.actions}><Button size="sm" variant="secondary" icon={PencilLine} onClick={() => setCorrecting(by)}>{t('cases.admin.correct.open', { who })}</Button></div>}
            {correcting === by && <Correct c={c} by={by} part={part} options={options} onClose={() => setCorrecting(null)} onStale={onStale} onDone={(data) => { setCorrecting(null); onDone(data); }} />}
          </div>
        );
      })}
    </section>
  );
}

function Ask({ c, start, options, onClose, onDone }) {
  const { t, te } = useT();
  const toast = useToast();
  const [to, setTo] = useState(start?.to ?? null);
  const [code, setCode] = useState(start?.code ?? '');
  const [text, setText] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const own = code === 'own';
  const send = async () => {
    if (!to || !code || (own && !text.trim())) { setError({ key: 'cases.admin.questions.choose' }); return; }
    setBusy(true);
    setError(null);
    try {
      const { data } = await API.post(`/admin/cases/${c._id}/questions`, { to, ...(own ? { text: text.trim() } : { code }) });
      toast.show({ tone: 'success', title: t('cases.admin.questions.sent') });
      onDone(data);
    } catch (err) {
      setError(apiFieldErrors(err).text ?? apiError(err));
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={t('cases.admin.questions.own')} footer={<><Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button><Button icon={Send} loading={busy} onClick={send}>{t('cases.admin.questions.send')}</Button></>}>
      <div className={styles.dialogBody}>
        <RadioCardGroup legend={t('cases.admin.questions.to')} name="ask-to" columns={2} value={to} onChange={setTo} options={PEOPLE.map((p) => ({ value: p, title: whoWord(t, p), description: c.people[p].name }))} />
        <Select label={t('cases.admin.questions.which')} placeholder="—" value={code} onChange={(e) => setCode(e.target.value)}
          options={[...options.readyQuestions.map((q) => ({ value: q, label: t(`cases.ask.${q}`) })), { value: 'own', label: t('cases.admin.questions.ownWords') }]} />
        {own && <TextArea label={t('cases.admin.questions.text')} hint={t('cases.admin.questions.textHint')} maxLength={options.questionMax} rows={3} urdu value={text} onChange={(e) => setText(e.target.value)} />}
        {error && <Alert tone="danger">{te(error)}</Alert>}
      </div>
    </Dialog>
  );
}

export function Questions({ c, suggested, options, onDone }) {
  const { t, formatDate } = useT();
  const [asking, setAsking] = useState(null); // {} or a ready question { to, code }
  const words = (q) => (q.code ? t(`cases.ask.${q.code}`) : q.text);
  const open = c.status === 'open' && options;
  if (!open && c.questions.length === 0) return null;
  return (
    <section className={styles.section} aria-labelledby="ask-title">
      <h2 id="ask-title" className={styles.title}><MessageCircleQuestion size={20} aria-hidden="true" /> {t('cases.admin.questions.title')}</h2>
      {c.questions.length > 0 && (
        <ul className={styles.list}>
          {c.questions.map((q) => (
            <li key={q._id} className={styles.question}>
              <p className={styles.strong} dir="auto">{words(q)}</p>
              <p className={styles.muted}>{t('cases.admin.questions.asked', { who: whoWord(t, q.to), date: formatDate(q.askedAt) })}</p>
              {q.reply ? voiceLine(t, q.reply) || <p className={styles.words} dir="auto">{q.reply.text}</p> : <p className={styles.muted}>{t('cases.admin.questions.noReply', { date: formatDate(q.dueAt) })}</p>}
              <AdminRecording caseId={c._id} recording={q.reply?.recording} />
            </li>
          ))}
        </ul>
      )}
      {open && (
        <>
          {suggested.length > 0 && <p className={styles.muted}>{t('cases.admin.questions.ready')}</p>}
          <div className={styles.actions}>
            {suggested.map((q) => <Button key={`${q.to}:${q.code}`} size="sm" variant="secondary" icon={ListPlus} onClick={() => setAsking(q)}>{t('cases.admin.questions.askWho', { who: whoWord(t, q.to) })}: {words(q)}</Button>)}
            <Button size="sm" variant="secondary" icon={MessageCircleQuestion} onClick={() => setAsking({})}>{t('cases.admin.questions.own')}</Button>
          </div>
        </>
      )}
      {asking && <Ask c={c} start={asking} options={options} onClose={() => setAsking(null)} onDone={(data) => { setAsking(null); onDone(data); }} />}
    </section>
  );
}

const WITH_AMOUNT = ['other_amount', 'still_owed'];
// onSave(body) sends it (a new kind to the case, an old kind through the old way of Module 4) and rejects when it fails.
export function DecisionForm({ c, onSave }) {
  const { t, te, formatDate, formatNumber } = useT();
  const [now] = useState(() => new Date());
  const [decision, setDecision] = useState(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const until = formatDate(c.answerDueAt);
  const withAmount = WITH_AMOUNT.includes(decision);
  const words = (d) => (c.fromDispute
    ? { title: t(`booking.dispute.decision.${d}`), description: t(`adminm4.disputes.effect.${d}`) }
    : { title: t(`cases.admin.choice.${d}`), description: t(`cases.admin.effect.${d}`) });
  const save = async () => {
    const rupees = withAmount ? amountOf(amount) : null;
    const found = {};
    if (!decision) found.decision = 'cases.admin.decide.needChoice';
    if (withAmount && !rupees) found.amount = 'cases.admin.decide.needAmount';
    if (rupees > AMOUNT_MAX) found.amount = { code: 'CASE_AMOUNT_INVALID', params: { max: formatNumber(AMOUNT_MAX) } };
    if (note.trim().length < 5) found.note = 'cases.admin.decide.needNote';
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      await onSave({ decision, ...(withAmount ? { amount: rupees } : {}), note: note.trim() });
    } catch (err) {
      const fields = apiFieldErrors(err);
      setErrors({ note: fields.note, amount: fields.amount, all: fields.note || fields.amount ? null : apiError(err) });
      setBusy(false);
    }
  };
  return (
    <section className={styles.section} aria-label={t('cases.admin.decide.title')}>
      <h2 className={styles.title}><Gavel size={20} aria-hidden="true" /> {t('cases.admin.decide.title')}</h2>
      {!c.canDecide ? <p className={styles.notice}>{t('cases.admin.decide.closedUntil', { date: until })}</p> : (
        <>
          {!c.answer && new Date(c.answerDueAt) > now && <p className={styles.urgent}>{t('cases.admin.decide.canStillAnswer', { date: until })}</p>}
          <RadioCardGroup legend={t('cases.admin.decide.choose')} name="case-decision" value={decision} onChange={setDecision} error={errors.decision} options={c.decisions.map((d) => ({ value: d, ...words(d) }))} />
          {withAmount && <MaskedField mask="rupees" prefix="Rs" max={AMOUNT_MAX} label={t('cases.admin.decide.amount')} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} error={errors.amount} />}
          {c.kind === 'behaviour' && <p className={styles.urgent}>{t('cases.admin.decide.behaviourNote')}</p>}
          <TemplatePicker kind="dispute_decision" onPick={setNote} />
          <TextArea label={t('cases.admin.decide.note')} hint={t('cases.admin.decide.noteHint')} maxLength={500} rows={4} urdu value={note} onChange={(e) => setNote(e.target.value)} error={errors.note} />
          <p className={styles.muted}>{t('cases.noMoney')}</p>
          <p className={styles.muted}>{t('cases.admin.decide.final')}</p>
          {errors.all && <Alert tone="danger">{te(errors.all)}</Alert>}
          <div className={styles.actions}><Button icon={Gavel} loading={busy} onClick={save}>{t('cases.admin.decide.save')}</Button></div>
        </>
      )}
    </section>
  );
}
