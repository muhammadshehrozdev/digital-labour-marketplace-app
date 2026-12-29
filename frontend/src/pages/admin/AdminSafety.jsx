// /admin/safety — what workers and customers tell about safety (Module 10): open ones first; "hurt" and "threat" are marked. An admin says "I have
// read it", and closes a report with a short answer that only the person who wrote it gets.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Send, Siren } from 'lucide-react';
import API from '../../api';
import { Alert, Badge, Button, Dialog, EmptyState, PageHeader, Pagination, RadioCardGroup, Select, Skeleton, TextArea, useToast } from '../../components/ui';
import { ReportLine } from '../../features/visits/SafetyReports';
import { useApiQuery } from '../../hooks/useApiQuery';
import { useTaxonomy } from '../../hooks/useTaxonomy';
import { useDocumentTitle, useT } from '../../i18n';
import { apiError, apiFieldErrors } from '../../utils/apiErrors';
import parts from '../../features/visits/Visits.module.css';
import styles from './Admin.module.css';

const STATUSES = ['all', 'open', 'seen', 'closed'];
const REPLIES = ['contacted', 'noted', 'use_case', 'other'];
const FIRST = ['injury', 'threat'];

function CloseDialog({ report: r, onClose, onDone }) {
  const { t, te } = useT();
  const [code, setCode] = useState(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!code) { setError({ code: 'SAFETY_REPLY_INVALID' }); return; }
    setBusy(true);
    setError(null);
    try {
      await API.patch(`/admin/safety-reports/${r._id}`, { status: 'closed', reply: { code, note: note.trim() } });
      onDone('visits.admin.closedDone');
    } catch (err) {
      setError(apiFieldErrors(err).reply ?? apiError(err));
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={t('visits.admin.closeTitle', { code: r.code })} footer={<><Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button><Button icon={Send} loading={busy} onClick={send}>{t('visits.admin.close')}</Button></>}>
      <div className={parts.flow}>
        <RadioCardGroup legend={t('visits.admin.replyLabel')} name="reply" value={code} onChange={(v) => { setError(null); setCode(v); }} options={REPLIES.map((x) => ({ value: x, title: t(`visits.admin.reply.${x}`) }))} />
        <TextArea label={t('visits.admin.noteLabel')} hint={t('visits.admin.noteHint')} maxLength={300} rows={3} urdu value={note} onChange={(e) => setNote(e.target.value)} />
        {error && <Alert tone="danger">{te(error)}</Alert>}
      </div>
    </Dialog>
  );
}

export default function AdminSafety() {
  const { t, te } = useT();
  const toast = useToast();
  const { skillName } = useTaxonomy();
  useDocumentTitle(t('visits.admin.nav'));
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [closing, setClosing] = useState(null);
  const [busy, setBusy] = useState(null);
  const { data, error, reload } = useApiQuery('/admin/safety-reports', { status, page: String(page) }, { refreshKey: refresh, keepPrevious: true });
  const done = (key) => { setClosing(null); setRefresh((n) => n + 1); toast.show({ tone: 'success', title: t(key) }); };
  const seen = async (r) => {
    setBusy(r._id);
    try {
      await API.patch(`/admin/safety-reports/${r._id}`, { status: 'seen' });
      done('visits.admin.seenDone');
    } catch (err) {
      toast.show({ tone: 'danger', title: te(apiError(err)) });
      setRefresh((n) => n + 1);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div>
      <PageHeader title={t('visits.admin.nav')} description={t('visits.admin.lead')} />
      <div className={styles.filters}>
        <Select label={t('visits.admin.show')} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} options={STATUSES.map((s) => ({ value: s, label: t(`visits.admin.status.${s}`) }))} />
      </div>
      {error && <Alert tone="danger" action={<Button size="sm" variant="secondary" onClick={reload}>{t('common.tryAgain')}</Button>}>{te(error)}</Alert>}
      {!data && !error && <Skeleton variant="block" height={240} />}
      {data && (
        <>
          <p className={styles.count} aria-live="polite">{t('visits.admin.count', { count: data.open })}</p>
          {data.reports.length === 0 ? <EmptyState art="all-done" headingLevel={2} title={t('visits.admin.empty')} description={t('visits.admin.emptyText')} /> : (
            <ul className={parts.list}>
              {data.reports.map((r) => {
                const other = r.role === 'worker' ? 'customer' : 'worker';
                return (
                  <ReportLine key={r._id} report={r}>
                    {FIRST.includes(r.kind) && r.status !== 'closed' && <p className={parts.plain}><Badge tone="danger" icon={Siren}>{t('visits.admin.first')}</Badge></p>}
                    {!r.text && <p className={parts.muted}>{t('visits.admin.noWords')}</p>}
                    <p className={parts.plain}>{t(`visits.admin.from.${r.role}`, { name: r[r.role]?.name ?? '' })} · {t(`visits.admin.other.${other}`, { name: r[other]?.name ?? '' })}</p>
                    <p className={parts.muted}>{skillName({ skillId: r.work.skillId, name: r.work.skillName })} · <span dir="auto">{r.work.area}</span>, <span dir="auto">{r.work.city}</span></p>
                    <div className={parts.actions}>
                      <Link className={parts.link} to={`/admin/users?user=${encodeURIComponent(r.user)}`}>{t('visits.admin.phoneOf', { name: r[r.role]?.name ?? '' })}</Link>
                      <Link className={parts.link} to={`/admin/bookings?q=${encodeURIComponent(r.booking.code)}`}>{t('visits.admin.openBooking', { code: r.booking.code })}</Link>
                      {r.status === 'open' && <Button size="sm" variant="secondary" icon={Check} loading={busy === r._id} onClick={() => seen(r)}>{t('visits.admin.see')}</Button>}
                      {r.status !== 'closed' && <Button size="sm" icon={Send} onClick={() => setClosing(r)}>{t('visits.admin.close')}</Button>}
                    </div>
                  </ReportLine>
                );
              })}
            </ul>
          )}
          <Pagination page={data.page} pages={Math.max(1, Math.ceil(data.total / data.limit))} onChange={setPage} />
        </>
      )}
      {closing && <CloseDialog report={closing} onClose={() => setClosing(null)} onDone={done} />}
    </div>
  );
}
