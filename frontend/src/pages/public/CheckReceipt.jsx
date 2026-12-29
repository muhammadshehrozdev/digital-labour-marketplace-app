// /check — "Check a receipt" (Module 8), for everybody, without a login. The receipt stands after "#" in the link, so the browser
// never sends it with the page; this page reads it and asks the server at once. Or: paste the link, or (from paper) write three
// small fields. Four answers with a big icon and words: matches, not the same any more, not from this website, cannot say.
import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { CircleHelp, Link2, ReceiptText, RotateCcw, SearchCheck, ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react';
import API from '../../api';
import { Alert, Button, PageHeader, Spinner, TextArea, TextField } from '../../components/ui';
import ListenButton from '../../features/wage/ListenButton';
import { LONG_DATE, receiptFrom } from '../../features/record/recordText';
import { useDocumentTitle, useT } from '../../i18n';
import { apiError } from '../../utils/apiErrors';
import styles from '../../features/record/Record.module.css';

const LOOK = { match: [ShieldCheck, 'match'], problem: [ShieldAlert, 'problem'], not_ours: [ShieldQuestion, 'notOurs'], cannot_say: [CircleHelp, 'cannotSay'] };
const KINDS = ['offer', 'agreement', 'photo_added', 'photo_removed', 'photo_expired', 'payment', 'work_done', 'dispute_decided', 'closed'];

// The lines of an answer, for the screen and for the voice. The first one is the answer itself.
function answerLines(t, day, a) {
  const lines = [t(`record.check.${(LOOK[a.result] ?? LOOK.cannot_say)[1]}`)];
  if (a.result !== 'match') return lines;
  if (KINDS.includes(a.kind) && a.eventAt) lines.push(t('record.check.step', { step: t(`record.check.kind.${a.kind}`), date: day(a.eventAt) }));
  if (a.newer > 0) lines.push(t('record.check.newer', { count: a.newer }));
  if (a.incomplete) lines.push(t('record.check.incomplete'));
  return lines;
}

function Answer({ answer, onAgain }) {
  const { t, formatDate } = useT();
  const [Icon] = LOOK[answer.result] ?? LOOK.cannot_say;
  const day = (iso) => formatDate(iso, LONG_DATE);
  const [main, ...more] = answerLines(t, day, answer);
  return (
    <section className={styles.answer} data-testid="check-answer" data-result={answer.result} role="status">
      <Icon size={72} strokeWidth={1.75} aria-hidden="true" />
      <p className={styles.answerLine}>{main}</p>
      {more.map((line) => <p key={line} className={styles.plain}>{line}</p>)}
      <div className={styles.actions}>
        <ListenButton build={(spokenT) => answerLines(spokenT, day, answer).join(' ')} />
        <Button variant="secondary" icon={RotateCcw} onClick={onAgain}>{t('record.check.again')}</Button>
      </div>
    </section>
  );
}

const EMPTY = { booking: '', n: '', code: '' };

export default function CheckReceipt() {
  const { t, te } = useT();
  const { hash } = useLocation();
  useDocumentTitle(t('record.check.title'));
  const fromLink = hash.startsWith('#r=') ? receiptFrom(hash) : null;
  const [state, setState] = useState({ busy: Boolean(fromLink), answer: null, error: null, from: null });
  const [link, setLink] = useState('');
  const [paper, setPaper] = useState(EMPTY);

  const ask = useCallback((body, from) => API.post('/records/check', body)
    .then(({ data }) => setState({ busy: false, answer: data, error: null, from }))
    .catch((err) => setState({ busy: false, answer: null, error: apiError(err), from })), []);
  useEffect(() => {
    if (fromLink) ask({ receipt: fromLink }, 'hash');
  }, [fromLink, ask]);

  const send = (body, from) => {
    setState({ busy: true, answer: null, error: null, from });
    ask(body, from);
  };
  const required = (from) => setState({ busy: false, answer: null, error: { code: 'RECEIPT_REQUIRED' }, from });
  const checkLink = (e) => {
    e.preventDefault();
    if (!link.trim()) { required('link'); return; }
    const receipt = receiptFrom(link);
    if (receipt) send({ receipt }, 'link');
    else setState({ busy: false, answer: { result: 'not_ours' }, error: null, from: 'link' }); // a link that was cut off: nothing to ask the server
  };
  const checkPaper = (e) => {
    e.preventDefault();
    const n = Number(paper.n.trim());
    if (!paper.booking.trim() || !paper.code.trim() || !Number.isInteger(n) || n < 1) { required('paper'); return; }
    send({ booking: paper.booking.trim().toUpperCase(), n, code: paper.code.trim() }, 'paper');
  };
  const again = () => { setState({ busy: false, answer: null, error: null, from: null }); setLink(''); setPaper(EMPTY); };
  const set = (key) => (e) => setPaper((p) => ({ ...p, [key]: e.target.value }));
  const errorFor = (from) => state.error && state.from === from && <Alert tone="danger">{te(state.error)}</Alert>;

  return (
    <div className={styles.page}>
      <PageHeader title={t('record.check.title')} description={t('record.check.lead')} />
      {state.busy && <p className={styles.seal} role="status"><Spinner size={24} /> {t('record.check.checking')}</p>}
      {errorFor('hash')}
      {state.answer ? <Answer answer={state.answer} onAgain={again} /> : (
        <div className={styles.two}>
          <form className={styles.section} aria-labelledby="check-link" onSubmit={checkLink} noValidate>
            <h2 id="check-link" className={styles.sectionTitle}><Link2 size={20} aria-hidden="true" /> {t('record.check.link')}</h2>
            <TextArea label={t('record.check.link')} hint={t('record.check.linkHint')} value={link} onChange={(e) => setLink(e.target.value)} assist="record.link" speak={false} rows={3} />
            {errorFor('link')}
            <div className={styles.actions}><Button type="submit" size="lg" icon={SearchCheck} disabled={state.busy}>{t('record.check.button')}</Button></div>
          </form>
          <form className={styles.section} aria-labelledby="check-paper" onSubmit={checkPaper} noValidate>
            <h2 id="check-paper" className={styles.sectionTitle}><ReceiptText size={20} aria-hidden="true" /> {t('record.check.paper')}</h2>
            <p className={styles.muted}>{t('record.check.paperHint')}</p>
            <TextField label={t('wage.record.code')} placeholder="BK-2026-000001" dir="ltr" maxLength={20} autoComplete="off" value={paper.booking} onChange={set('booking')} assist="record.booking" speak={false} />
            <TextField label={t('record.receipt.step')} inputMode="numeric" dir="ltr" maxLength={9} autoComplete="off" value={paper.n} onChange={set('n')} assist="record.step" speak={false} />
            <TextField label={t('record.receipt.code')} hint={t('record.check.codeHint')} dir="ltr" maxLength={40} autoComplete="off" value={paper.code} onChange={set('code')} assist="record.code" speak={false} />
            {errorFor('paper')}
            <div className={styles.actions}><Button type="submit" size="lg" icon={SearchCheck} disabled={state.busy}>{t('record.check.button')}</Button></div>
          </form>
        </div>
      )}
    </div>
  );
}
