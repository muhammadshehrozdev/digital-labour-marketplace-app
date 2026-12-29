// /bookings/:id/cases/:caseId and /worker/jobs/:id/cases/:caseId — one case for the two people (Module 9): where it stands, what must be
// done, what both said, the questions of the admin, the own recordings and the decision. The server decides what each person may see.
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeft, Handshake, MessageCircle, Send } from 'lucide-react';
import API from '../../api';
import { Alert, Button, ConfirmDialog, EmptyState, PageHeader, TextArea, useToast } from '../../components/ui';
import { useAuth } from '../../context/auth';
import CaseFlow from '../../features/cases/CaseFlow';
import { CaseState, Decision, HearIt, OptionsError, Said } from '../../features/cases/CaseParts';
import { useMoney } from '../../features/cases/useMoney';
import VoiceBox, { VoiceInstead } from '../../features/cases/VoiceBox';
import { basePath, byVoice, kindText } from '../../features/cases/caseText';
import { useCaseOptionsQuery } from '../../features/cases/useCaseOptions';
import { useApiQuery } from '../../hooks/useApiQuery';
import { useTaxonomy } from '../../hooks/useTaxonomy';
import { useDocumentTitle, useT } from '../../i18n';
import { PageLoading } from '../../routes/guards';
import { apiError, apiFieldErrors } from '../../utils/apiErrors';
import styles from '../../features/cases/Cases.module.css';

function Question({ c, q, textMax, onChanged }) {
  const { t, te, formatDate } = useT();
  const toast = useToast();
  const [text, setText] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const words = q.code ? t(`cases.ask.${q.code}`) : q.text;
  const send = async () => {
    if (!text.trim()) { setError({ code: 'REPLY_EMPTY' }); return; }
    setBusy(true);
    setError(null);
    try {
      const { data } = await API.post(`/cases/${c._id}/questions/${q._id}/reply`, { text: text.trim() });
      toast.show({ tone: 'success', title: t('cases.page.replySent') });
      onChanged(data.case);
    } catch (err) {
      setError(apiFieldErrors(err).text ?? apiError(err));
      setBusy(false);
    }
  };
  return (
    <li className={styles.question}>
      <p className={styles.strong} dir="auto">{words}</p>
      <HearIt what={words} build={(tt) => (q.code ? tt(`cases.ask.${q.code}`) : tt('cases.page.questions'))} written={q.code ? '' : q.text} />
      {q.reply ? <div><p className={styles.muted}>{t('cases.page.yourReply')}</p>{byVoice(q.reply) ? <p className={styles.plain}>{t('cases.page.byVoice')}</p> : <p className={styles.words} dir="auto">{q.reply.text}</p>}</div> : c.actions.reply.includes(q._id) && (
        <>
          <p className={styles.muted}>{t('cases.page.replyUntil', { date: formatDate(q.dueAt) })}</p>
          <TextArea label={t('cases.page.yourReply')} maxLength={textMax} rows={3} urdu value={text} onChange={(e) => setText(e.target.value)} error={error} assist="cases.reply" />
          <p className={styles.muted}>{t('cases.whoReadsReply')}</p>
          <div className={styles.actions}><Button icon={Send} loading={busy} onClick={send}>{t('cases.page.reply')}</Button></div>
          {!text.trim() && <VoiceInstead c={c} target={q._id} before={() => API.post(`/cases/${c._id}/questions/${q._id}/reply`, { text: '', voice: true })} onChanged={onChanged} />}
        </>
      )}
      {!q.reply && error && !c.actions.reply.includes(q._id) && <Alert tone="danger">{te(error)}</Alert>}
      <VoiceBox c={c} target={q._id} recording={q.reply?.recording ?? null} onChanged={onChanged} />
    </li>
  );
}

const BY_VOICE = { stance: null, card: null, text: '', claims: [], voice: true };

export default function CasePage() {
  const { id, caseId } = useParams();
  const { user } = useAuth();
  const viewer = user?.role === 'worker' ? 'worker' : 'customer';
  const { t, te, formatDate } = useT();
  const toast = useToast();
  const { skillName } = useTaxonomy();
  const money = useMoney();
  const meta = useCaseOptionsQuery();
  const { options } = meta;
  useDocumentTitle(t('cases.page.title'));
  const { data, error, status, loading } = useApiQuery(`/cases/${encodeURIComponent(caseId)}`);
  const [fresh, setFresh] = useState(null);
  const [answering, setAnswering] = useState(false);
  const [now] = useState(() => new Date());
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const back = basePath(viewer, encodeURIComponent(id));
  if (loading) return <PageLoading />;
  if (status === 404 || status === 400) return <EmptyState art="not-found" headingLevel={1} title={t('cases.page.notFound')} description={t('cases.page.notFoundText')} action={<Button to={back}>{t('record.back')}</Button>} />;
  if (error) return <Alert tone="danger">{te(error)}</Alert>;

  const c = fresh ?? data.case;
  const opener = c.openedBy === viewer;
  const hidden = c.kind === 'behaviour';
  const [mine, others] = opener ? [c.statement, c.answer] : [c.answer, c.statement];
  const otherRole = viewer === 'worker' ? 'customer' : 'worker';
  const youSaid = { text: t('cases.page.youSaid'), spoken: (tt) => tt('cases.page.youSaid') };
  const otherSaid = { text: t('cases.page.otherSaid'), spoken: (tt) => tt('cases.page.otherSaid') };

  const answer = async (body) => {
    const { data: got } = await API.post(`/cases/${c._id}/answer`, body);
    setFresh(got.case);
    setAnswering(false);
    toast.show({ tone: 'success', title: t('cases.answer.sent') });
  };
  const voiced = (got) => { setFresh(got); setAnswering(false); };
  const withdraw = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const { data: got } = await API.post(`/cases/${c._id}/withdraw`, {});
      setFresh(got.case);
      toast.show({ tone: 'success', title: t('cases.solvedDone') });
    } catch (err) {
      setProblem(apiError(err));
    } finally {
      setBusy(false);
      setClosing(false);
    }
  };

  return (
    <div className={`${styles.page} ${styles.flow}`}>
      <Button to={back} variant="ghost" size="sm" icon={ArrowLeft}>{t('record.back')}</Button>
      <PageHeader
        eyebrow={<span>{t('cases.page.code')} <span dir="ltr" className="tabular">{c.code}</span> · <span dir="ltr" className="tabular">{c.booking.code}</span></span>}
        title={kindText(t, c.kind)}
        description={`${skillName({ skillId: c.booking.skillId, name: c.booking.skillName })} · ${c.otherName}`}
      />
      <CaseState c={c} viewer={viewer} />
      <p className={styles.muted}>{t(opener ? 'cases.card.byYou' : 'cases.card.byOther', { date: formatDate(c.openedAt) })}</p>
      {c.payment && <p className={styles.notice}>{t('cases.page.paymentLine', { amount: money(c.payment.amount) })}</p>}
      {problem && <Alert tone="danger">{te(problem)}</Alert>}
      {c.decision && <Decision c={c} />}

      {!opener && hidden && c.status === 'open' && <p className={styles.notice}>{t('cases.answer.behaviour')}</p>}
      {others && <Said part={others} title={otherSaid} speaker={otherRole} />}
      {opener && !others && <p className={styles.notice}>{t(c.answered ? 'cases.page.answeredHidden' : 'cases.page.noAnswer')}</p>}

      {c.actions.answer && !answering && (
        <section className={`${styles.section} ${styles.mustAct}`} aria-labelledby="answer-title">
          <h2 id="answer-title" className={styles.title}>{t('cases.answer.title')}</h2>
          <p className={styles.plain}>{new Date(c.answerDueAt) > now ? t('cases.answer.until', { date: formatDate(c.answerDueAt) }) : t('cases.answer.late')}</p>
          <OptionsError {...meta} />
          <div className={styles.actions}><Button size="lg" icon={MessageCircle} disabled={!options} onClick={() => setAnswering(true)}>{t('cases.answer.title')}</Button></div>
        </section>
      )}
      {c.actions.answer && answering && (
        <CaseFlow answering focusFirst bookingId={c.booking._id} viewer={viewer} kind={c.kind} cards={options.cards} values={options.claims} textMax={options.textMax} onSend={answer} onCancel={() => setAnswering(false)}
          voiceInstead={hidden && <VoiceInstead c={c} target="statement" before={() => API.post(`/cases/${c._id}/answer`, BY_VOICE)} onChanged={voiced} />} />
      )}

      {mine && <Said part={mine} title={youSaid}><VoiceBox c={c} target="statement" recording={mine.recording ?? null} onChanged={setFresh} /></Said>}
      {c.questions.length > 0 && (
        <section className={[styles.section, c.actions.reply.length > 0 && styles.mustAct].filter(Boolean).join(' ')} aria-labelledby="questions-title">
          <h2 id="questions-title" className={styles.title}>{t('cases.page.questions')}</h2>
          <ul className={styles.list}>{c.questions.map((q) => <Question key={q._id} c={c} q={q} textMax={options?.textMax} onChanged={setFresh} />)}</ul>
        </section>
      )}
      {c.actions.withdraw && <div className={styles.actions}><Button variant="secondary" icon={Handshake} onClick={() => setClosing(true)}>{t('cases.solved')}</Button></div>}
      <ConfirmDialog open={closing} title={t('cases.solved')} message={t('cases.solvedAsk')} confirmLabel={t('cases.solved')} loading={busy} onConfirm={withdraw} onCancel={() => setClosing(false)} />
    </div>
  );
}
