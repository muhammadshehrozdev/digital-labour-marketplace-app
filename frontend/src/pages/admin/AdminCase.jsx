// Admin: one case on a whole page (Module 9). The order is the order of the work: is the record in order, what was agreed, what both say
// next to the record, what is missing, questions, payments, steps, photos, earlier decisions, and at the end the decision of a person.
// The website proposes nothing and says of nobody that he is right.
import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Camera } from 'lucide-react';
import API from '../../api';
import { Alert, Button, EmptyState, PageHeader, Skeleton, useToast } from '../../components/ui';
import ShortcutsHelp, { ShortcutsButton } from '../../features/admin/ShortcutsHelp';
import { useReviewShortcuts } from '../../features/admin/useReviewShortcuts';
import { ClaimTable, DecisionForm, Questions, WordsOfBoth } from '../../features/cases/AdminParts';
import { isStale, missingText, summaryText, whoWord } from '../../features/cases/adminText';
import { Decision, OptionsError } from '../../features/cases/CaseParts';
import { kindText } from '../../features/cases/caseText';
import { useCaseOptionsQuery } from '../../features/cases/useCaseOptions';
import { useMoney } from '../../features/cases/useMoney';
import AdminVisitCard from '../../features/visits/AdminVisitCard';
import BookingTimeline from '../../features/booking/BookingTimeline';
import { PhotoStages } from '../../features/record/PhotosCard';
import { RecordSteps } from '../../features/record/RecordParts';
import PaymentsCard from '../../features/wage/PaymentsCard';
import TermsSummary from '../../features/wage/TermsSummary';
import { useApiQuery } from '../../hooks/useApiQuery';
import { useTaxonomy } from '../../hooks/useTaxonomy';
import { useDocumentTitle, useT } from '../../i18n';
import { PageLoading } from '../../routes/guards';
import { apiError } from '../../utils/apiErrors';
import styles from '../../features/cases/Cases.module.css';

const BAD = ['changed', 'incomplete'];
const canStillDecide = (c) => c.status === 'open' && !c.unfinished;

// What the booking page and its record know: the agreed price, the payments, the steps, the photos (each look at a photo is logged).
function Booking({ booking: b, record: r, visit }) {
  const { t } = useT();
  return (
    <>
      {b?.paymentSummary && <PaymentsCard booking={b} viewer="admin" />}
      {visit}
      {r?.photos.length > 0 && (
        <section className={styles.section} aria-labelledby="case-photos">
          <h2 id="case-photos" className={styles.title}><Camera size={20} aria-hidden="true" /> {t('record.photos.title')}</h2>
          {r.photos.some((p) => p.canSee) && <p className={styles.muted}>{t('record.admin.logged')}</p>}
          <PhotoStages photos={r.photos} bookingId={b?._id ?? r.booking._id} viewer="admin" />
        </section>
      )}
      {r?.entries.length > 0 ? <RecordSteps entries={r.entries} /> : b && <BookingTimeline timeline={b.timeline} />}
    </>
  );
}

function Case({ id }) {
  const { t, te, formatDate } = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const { state } = useLocation();
  const { skillName } = useTaxonomy();
  const money = useMoney();
  const meta = useCaseOptionsQuery();
  const { options } = meta;
  const { data, error, status, loading, reload } = useApiQuery(`/admin/cases/${encodeURIComponent(id)}`);
  const [fresh, setFresh] = useState(null);
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const got = fresh ?? data;
  const c = got?.case;
  const bookingId = c?.booking._id ?? null;
  const booking = useApiQuery(bookingId && `/admin/bookings/${bookingId}`, undefined, { refreshKey: c?.status, keepPrevious: true });
  const record = useApiQuery(bookingId && `/bookings/${bookingId}/record`, undefined, { refreshKey: c?.status, keepPrevious: true });
  useDocumentTitle(c ? c.code : t('cases.admin.title'));

  const list = state?.list;
  const shortcuts = useMemo(() => {
    const go = (step) => () => {
      const next = (list ?? [])[(list ?? []).indexOf(id) + step];
      if (list?.includes(id) && next) navigate(`/admin/cases/${next}`, { state: { list } });
    };
    return { next: go(1), previous: go(-1), help: () => setHelp(true) };
  }, [list, id, navigate]);
  useReviewShortcuts(shortcuts, !help);

  if (loading && !got) return <PageLoading />;
  if (status === 404 || status === 400) return <EmptyState art="not-found" headingLevel={1} title={t('cases.page.notFound')} description="" action={<Button to="/admin/cases">{t('cases.admin.back')}</Button>} />;
  if (!got) return <Alert tone="danger" action={<Button size="sm" variant="secondary" onClick={reload}>{t('common.tryAgain')}</Button>}>{te(error)}</Alert>;

  const { sheet, earlier } = got;
  const b = booking.data?.booking;
  // Module 10: next to the claim table, which knows nothing of it; directly under it when the question is whether the worker came
  const visit = b && <AdminVisitCard booking={b} />;
  const recordState = got.record.state === 'sealed' ? 'ok' : got.record.state;
  // An old kind is decided in the old way (Module 4); its case is closed by the server. A new kind is decided here.
  const readAgain = async () => {
    try {
      const { data: now } = await API.get(`/admin/cases/${c._id}`);
      setFresh(now);
      return now.case;
    } catch { return c; } // the message of the first error is enough
  };
  const decide = async (body) => {
    setProblem(null);
    try {
      if (c.fromDispute) {
        await API.patch(`/admin/bookings/${bookingId}/dispute`, body);
        setFresh(null);
        reload();
      } else setFresh((await API.patch(`/admin/cases/${c._id}/decision`, { ...body, version: c.version })).data);
    } catch (err) {
      if (isStale(err) && !canStillDecide(await readAgain())) { setProblem(apiError(err)); return; } // the form is gone: the message stands on the page
      throw err;
    }
    toast.show({ tone: 'success', title: t('cases.admin.decide.saved') });
  };
  const apply = async () => {
    setBusy(true);
    setProblem(null);
    try {
      setFresh((await API.post(`/admin/cases/${c._id}/apply`, {})).data);
    } catch (err) {
      setProblem(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.page}>
      <Button to="/admin/cases" variant="ghost" size="sm" icon={ArrowLeft}>{t('cases.admin.back')}</Button>
      <PageHeader
        eyebrow={<span><span dir="ltr" className="tabular">{c.code}</span> · <span dir="ltr" className="tabular">{c.booking.code}</span></span>}
        title={kindText(t, c.kind)}
        description={`${skillName({ skillId: c.booking.skillId, name: c.booking.skillName })} · ${c.people.worker.name} (${c.people.worker.workerIdCode}) · ${c.people.customer.name}`}
        actions={<ShortcutsButton onClick={() => setHelp(true)} />}
      />
      <p className={styles.muted}>{t('cases.admin.openedBy', { who: whoWord(t, c.openedBy), date: formatDate(c.openedAt) })} · <strong>{t(`cases.admin.turn.${c.mustAct ?? 'closed'}`)}</strong></p>

      <Alert tone={BAD.includes(recordState) ? 'danger' : 'info'}>{t(`cases.admin.record.${recordState}`)}</Alert>
      {BAD.includes(got.caseRecord.state) && <Alert tone="danger">{t('cases.admin.caseRecord.problem', { state: t(`cases.admin.caseRecord.${got.caseRecord.state}`) })}</Alert>}
      {c.decision && <Decision c={c} />}
      {c.unfinished && <Alert tone="warning" action={<Button size="sm" loading={busy} onClick={apply}>{t('cases.admin.decide.apply')}</Button>}>{t(c.fromDispute ? 'cases.admin.decide.notClosed' : 'cases.admin.decide.notApplied')}</Alert>}
      {problem && <Alert tone="danger">{te(problem)}</Alert>}
      <OptionsError {...meta} />

      {b?.terms && <TermsSummary booking={b} viewer="admin" />}
      <section className={styles.section} aria-labelledby="summary-title">
        <h2 id="summary-title" className={styles.title}>{t('cases.admin.summary')}</h2>
        {sheet.summary.length === 0 ? <p className={styles.plain}>{t('cases.admin.nobody')}</p> : <ul className={styles.next}>{sheet.summary.map((s, i) => <li key={i}>{summaryText(t, money, s)}</li>)}</ul>}
      </section>
      <ClaimTable sheet={sheet} day={formatDate(c.booking.preferredDate)} />
      {c.kind === 'no_show_contested' && visit}
      <WordsOfBoth c={c} options={options} onDone={setFresh} onStale={readAgain} />
      <section className={styles.section} aria-labelledby="missing-title">
        <h2 id="missing-title" className={styles.title}>{t('cases.admin.missing.title')}</h2>
        {sheet.missing.length === 0 ? <p className={styles.plain}>{t('cases.admin.missing.nothing')}</p> : <ul className={styles.next}>{sheet.missing.map((m) => <li key={m} className={m === 'no_photos' ? styles.muted : undefined}>{missingText(t, m)}</li>)}</ul>}
      </section>
      <Questions c={c} suggested={sheet.suggested} options={options} onDone={setFresh} />

      {!b && booking.loading && <Skeleton variant="block" height={200} />}
      {(booking.error || record.error) && <Alert tone="danger">{te(booking.error ?? record.error)}</Alert>}
      <Booking booking={b} record={record.data?.record} visit={c.kind === 'no_show_contested' ? null : visit} />
      {b && <p className={styles.plain}><Link to={`/admin/bookings?q=${encodeURIComponent(c.booking.code)}`} className={styles.link}>{t('cases.admin.openBooking')}</Link></p>}

      <section className={styles.section} aria-labelledby="earlier-title">
        <h2 id="earlier-title" className={styles.title}>{t('cases.admin.earlier.title')}</h2>
        <ul className={styles.next}>
          {['customer', 'worker'].map((who) => (
            <li key={who}>{t('cases.admin.earlier.line', { who: whoWord(t, who), count: earlier[who].total })}
              {Object.entries(earlier[who].kinds).length > 0 && <span className={styles.muted}> ({Object.entries(earlier[who].kinds).map(([k, n]) => `${kindText(t, k)}: ${n}`).join(', ')})</span>}</li>
          ))}
        </ul>
        <p className={styles.muted}>{t('cases.admin.earlier.nothing')}</p>
      </section>
      {canStillDecide(c) && <DecisionForm key={c._id} c={c} onSave={decide} />}
      <ShortcutsHelp open={help} onClose={() => setHelp(false)} available={['next', 'previous', 'help']} />
    </div>
  );
}

// A new page for every case (J and K change only the address).
export default function AdminCase() {
  const { id } = useParams();
  return <Case key={id} id={id} />;
}
