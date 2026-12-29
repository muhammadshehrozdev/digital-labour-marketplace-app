// Admin: Work records (Module 8, /admin/records). Is the seal key there, what did the last daily check find, "Check now" (50
// bookings per request, so it also works with many bookings), the checkpoint file that the team keeps outside the database, the
// space of the photos, and the reported photos (Keep or Remove, with a reason). Nothing on this page changes or repairs a record.
import { useRef, useState } from 'react';
import { Download, FileSearch, Flag, ListChecks, SearchCheck, ShieldAlert, ShieldCheck, Trash2, TriangleAlert } from 'lucide-react';
import API from '../../api';
import { Alert, Badge, Button, Dialog, PageHeader, Skeleton, TextArea, useToast } from '../../components/ui';
import { filenameFrom, saveBlob } from '../../features/admin/adminHelpers';
import AskFirstPhoto from '../../features/record/AskFirstPhoto';
import recordStyles from '../../features/record/Record.module.css';
import { LONG_DATE, DATE_TIME, problemWord } from '../../features/record/recordText';
import { useApiQuery } from '../../hooks/useApiQuery';
import { useDocumentTitle, useT } from '../../i18n';
import { apiError } from '../../utils/apiErrors';
import styles from './Admin.module.css';
import { BookingDrawer } from './AdminBookings';

const MB = 1024 * 1024;
const STATES = ['sealed', 'waiting', 'incomplete', 'changed'];
const TONE = { changed: 'danger', incomplete: 'warning', waiting: 'info', sealed: 'success' };

function LogLine({ log }) {
  const { t } = useT();
  if (!log) return null;
  const Icon = log.ok ? ShieldCheck : ShieldAlert;
  return <p className={recordStyles.seal}><Icon size={18} aria-hidden="true" /> {log.ok ? t('record.admin.logOk') : t('record.admin.logBad', { seq: log.badSeq ?? '?', problem: t(`record.admin.log.${log.problemCode ?? 'content_changed'}`) })}</p>;
}

// The result of a check: the daily one or "Check now". Good news only when nothing at all was found, in the records and in the log,
// and every booking was reached (complete).
function CheckResult({ result, onOpen }) {
  const { t, formatDate } = useT();
  // \u2068 … \u2069: the date keeps its own direction, so the number after it stays apart from the time in Urdu
  const problem = result.log?.ok === false || result.found.length > 0 || result.states.changed > 0 || result.states.incomplete > 0;
  return (
    <>
      <p className={recordStyles.plain}>{t('record.admin.checkedOn', { date: `\u2068${formatDate(result.at, DATE_TIME)}\u2069`, count: result.checked })}{!result.finished && ` ${t('record.admin.notFinished')}`}</p>
      <div className={styles.statusRow}>
        {STATES.filter((s) => result.states[s]).map((s) => <Badge key={s} tone={TONE[s]}>{t(`record.admin.state.${s}`)}: {result.states[s]}</Badge>)}
      </div>
      <LogLine log={result.log} />
      {!problem && result.complete && <p className={recordStyles.seal}><ShieldCheck size={18} aria-hidden="true" /> {t('record.admin.good')}</p>}
      {result.found.length > 0 && (
        <>
          <h3 className={styles.sectionTitle}>{t('record.admin.found', { count: result.found.length })}</h3>
          <ul className={recordStyles.steps}>
            {result.found.map((f) => (
              <li key={f.booking} className={recordStyles.step}>
                <span className={recordStyles.stepTop}><strong dir="ltr" className="tabular">{f.booking}</strong> <Badge tone={TONE[f.state] ?? 'neutral'} icon={TriangleAlert}>{t(`record.admin.state.${f.state}`)}</Badge></span>
                {f.problems.map((p, i) => <span key={`${p.code}-${i}`}>{t(`record.admin.problem.${p.code}`)}: {problemWord(t, p)}</span>)}
                {f.bookingId && <span><Button size="sm" variant="secondary" onClick={() => onOpen(f.bookingId)}>{t('record.admin.openBooking', { code: f.booking })}</Button></span>}
              </li>
            ))}
          </ul>
        </>
      )}
      {problem && <Alert tone="warning">{t('record.admin.whatToDo')}</Alert>}
    </>
  );
}

const sum = (a, b) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, (a[k] ?? 0) + (b[k] ?? 0)]));

function CheckNow({ onOpen }) {
  const { t, te } = useT();
  const [soFar, setSoFar] = useState(null); // number of bookings while the check runs
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const run = async () => {
    setResult(null);
    setError(null);
    setSoFar(0);
    try {
      const all = { at: new Date().toISOString(), checked: 0, finished: true, complete: true, states: {}, found: [], log: null };
      let after = null;
      do {
        const { data } = await API.get('/admin/records/check', after === null ? undefined : { params: { after } });
        all.checked += data.checked;
        all.states = sum(all.states, data.states);
        all.found.push(...data.found);
        all.log ??= data.log;
        after = data.next;
        setSoFar(all.checked);
      } while (after !== null);
      setResult(all);
    } catch (err) {
      setError(apiError(err));
    } finally {
      setSoFar(null);
    }
  };
  return (
    <section className={recordStyles.section} aria-labelledby="check-now">
      <h2 id="check-now" className={recordStyles.sectionTitle}><SearchCheck size={20} aria-hidden="true" /> {t('record.admin.checkNow')}</h2>
      <div className={styles.actions}><Button icon={SearchCheck} loading={soFar !== null} onClick={run}>{t('record.admin.checkNow')}</Button></div>
      {soFar !== null && <p role="status">{t('record.admin.checking', { count: soFar })}</p>}
      {error && <Alert tone="danger">{te(error)}</Alert>}
      {result && <div className={recordStyles.form} data-testid="check-result" role="status"><CheckResult result={result} onOpen={onOpen} /></div>}
    </section>
  );
}

function Checkpoint() {
  const { t, te, formatDate } = useT();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [answer, setAnswer] = useState(null);
  const run = async (work) => {
    setBusy(true);
    setError(null);
    setAnswer(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof SyntaxError ? { code: 'CHECKPOINT_INVALID' } : apiError(err));
    } finally {
      setBusy(false);
    }
  };
  const download = () => run(async () => {
    const res = await API.get('/admin/records/checkpoint');
    saveBlob(new Blob([`${JSON.stringify(res.data, null, 2)}\n`], { type: 'application/json' }), filenameFrom(res.headers['content-disposition'], `checkpoint-${res.data.at.slice(0, 10)}.json`));
  });
  const compare = (file) => file && run(async () => {
    const { data } = await API.post('/admin/records/checkpoint/check', { file: JSON.parse(await file.text()) });
    setAnswer(data);
  });
  const words = answer && t(`record.admin.${{ match: 'checkpointMatch', problem: 'checkpointProblem' }[answer.result] ?? 'checkpointNotOurs'}`, { date: formatDate(answer.at, LONG_DATE), seq: answer.seq });
  return (
    <section className={recordStyles.section} aria-labelledby="checkpoint">
      <h2 id="checkpoint" className={recordStyles.sectionTitle}><FileSearch size={20} aria-hidden="true" /> {t('record.admin.checkpoint')}</h2>
      <p className={recordStyles.plain}>{t('record.admin.checkpointLead')}</p>
      <div className={styles.actions}>
        <Button icon={Download} loading={busy} onClick={download}>{t('record.admin.download')}</Button>
        <Button icon={FileSearch} variant="secondary" disabled={busy} onClick={() => input.current?.click()}>{t('record.admin.compare')}</Button>
        <input ref={input} type="file" accept=".json,application/json" className="visually-hidden" tabIndex={-1} aria-label={t('record.admin.compare')} onChange={(e) => { compare(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {error && <Alert tone="danger">{te(error)}</Alert>}
      {answer && <Alert tone={answer.result === 'match' ? 'success' : answer.result === 'problem' ? 'danger' : 'warning'}>{words}</Alert>}
    </section>
  );
}

function DecideDialog({ photo, decision, onDone, onClose }) {
  const { t, te } = useT();
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (note.trim().length < 5) { setError({ key: 'adminm4.disputes.needNote' }); return; }
    setBusy(true);
    setError(null);
    try {
      await API.patch(`/admin/work-photos/${photo._id}`, { decision, note: note.trim() });
      onDone();
    } catch (err) {
      setError(apiError(err));
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t(`record.admin.${decision}Title`)}
      footer={<><Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button><Button variant={decision === 'remove' ? 'danger' : 'primary'} loading={busy} onClick={send}>{t(`record.admin.${decision}`)}</Button></>}
    >
      <div className={recordStyles.form}>
        {decision === 'remove' && <p className={recordStyles.plain}>{t('record.admin.removeText')}</p>}
        <TextArea label={t('record.admin.reason')} hint={t('record.admin.reasonHint')} maxLength={500} rows={3} value={note} onChange={(e) => setNote(e.target.value)} urdu />
        {error && <Alert tone="danger">{te(error)}</Alert>}
      </div>
    </Dialog>
  );
}

function ReportedPhotos({ onOpen, onDecided }) {
  const { t, te, formatDate } = useT();
  const toast = useToast();
  const { data, error, reload } = useApiQuery('/admin/work-photos', { status: 'reported' });
  const [deciding, setDeciding] = useState(null); // { photo, decision }
  return (
    <section className={recordStyles.section} aria-labelledby="reported">
      <h2 id="reported" className={recordStyles.sectionTitle}><Flag size={20} aria-hidden="true" /> {t('record.admin.reports')}</h2>
      {error && <Alert tone="danger">{te(error)}</Alert>}
      {data && data.items.length === 0 && <p className={recordStyles.plain}>{t('record.admin.reportsNone')}</p>}
      {data && data.items.length > 0 && (
        <>
          <p className={recordStyles.muted}>{t('record.admin.logged')}</p>
          <ul className={recordStyles.photoList}>
            {data.items.map((p) => {
              const name = t('record.photos.alt', { stage: t(`record.photos.${p.stage}`), n: 1, by: t(`wage.terms.by.${p.by}`) });
              return (
                <li key={p._id} className={recordStyles.photo}>
                  <strong>{t('record.admin.reportLine', { by: t(`wage.terms.by.${p.report.by}`), reason: t(`record.photos.reason.${p.report.reason}`) })}</strong>
                  <span className={recordStyles.muted}>{t(`record.photos.${p.stage}`)} · {t('record.photos.byLine', { by: t(`wage.terms.by.${p.by}`), date: formatDate(p.at, DATE_TIME) })}</span>
                  <AskFirstPhoto bookingId={p.booking._id} photo={p} name={name} />
                  <div className={styles.actions}>
                    <Button size="sm" variant="secondary" icon={ShieldCheck} onClick={() => setDeciding({ photo: p, decision: 'keep' })}>{t('record.admin.keep')}<span className="visually-hidden">: {p.booking.code}</span></Button>
                    <Button size="sm" variant="danger" icon={Trash2} onClick={() => setDeciding({ photo: p, decision: 'remove' })}>{t('record.admin.remove')}<span className="visually-hidden">: {p.booking.code}</span></Button>
                    {p.booking.code && <Button size="sm" variant="ghost" onClick={() => onOpen(p.booking._id)}>{t('record.admin.openBooking', { code: p.booking.code })}</Button>}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {deciding && <DecideDialog {...deciding} onClose={() => setDeciding(null)} onDone={() => { setDeciding(null); toast.show({ tone: 'success', title: t('record.admin.decided') }); reload(); onDecided(); }} />}
    </section>
  );
}

export default function AdminRecords() {
  const { t, te, formatDate, formatNumber } = useT();
  useDocumentTitle(t('record.admin.nav'));
  const { data, error, reload } = useApiQuery('/admin/records', undefined, { keepPrevious: true });
  const [selected, setSelected] = useState(null);
  // \u200e (a hidden left-to-right mark): in Urdu the used number stays next to its unit ("1 MB", not "MB 1")
  const facts = data && [
    [t('record.admin.key'), <span key="key" dir="ltr" className="tabular">{data.key.keyId ?? t('record.admin.noKey')}</span>],
    [t('record.admin.started'), data.startedAt ? formatDate(data.startedAt, LONG_DATE) : t('common.empty')],
    [t('record.admin.entries'), formatNumber(data.entries)],
    [t('record.admin.unsigned'), formatNumber(data.unsigned)],
    [t('record.admin.space'), t('record.admin.spaceUsed', { used: `\u200e${Math.ceil(data.space.bytes / MB)}`, limit: Math.round(data.space.limit / MB) })],
  ];
  return (
    <div className={recordStyles.page}>
      <PageHeader title={t('record.admin.nav')} description={t('record.admin.lead')} />
      {error && <Alert tone="danger" action={<Button size="sm" variant="secondary" onClick={reload}>{t('common.tryAgain')}</Button>}>{te(error)}</Alert>}
      {!data && !error && <Skeleton variant="block" height={240} />}
      {data && (
        <>
          {data.key.state !== 'ok' && <Alert tone="danger">{t(data.key.state === 'missing' ? 'record.admin.keyMissing' : 'record.admin.keyInvalid')}</Alert>}
          <div className={recordStyles.two}>
            <section className={recordStyles.section} aria-labelledby="record-numbers">
              <h2 id="record-numbers" className={recordStyles.sectionTitle}><ListChecks size={20} aria-hidden="true" /> {t('record.admin.numbers')}</h2>
              <dl className={recordStyles.facts}>{facts.map(([name, value]) => <div key={name} className={recordStyles.fact}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
            </section>
            <section className={recordStyles.section} aria-labelledby="last-check">
              <h2 id="last-check" className={recordStyles.sectionTitle}><ShieldCheck size={20} aria-hidden="true" /> {t('record.admin.lastCheck')}</h2>
              {data.lastCheck ? <CheckResult result={data.lastCheck} onOpen={setSelected} /> : <p className={recordStyles.plain}>{t('record.admin.never')}</p>}
            </section>
          </div>
          <CheckNow onOpen={setSelected} />
          <ReportedPhotos onOpen={setSelected} onDecided={reload} />
          <Checkpoint />
        </>
      )}
      {selected && <BookingDrawer key={selected} id={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
