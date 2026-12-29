// Admin: the queue of the cases (Module 9): what can be decided first, then the longest waiting. A row opens the whole page of the case;
// there J and K go to the next and the previous case of this list.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Alert, Button, DataTable, EmptyState, PageHeader, Pagination, Select, Skeleton } from '../../components/ui';
import WaitingBadge from '../../features/admin/WaitingBadge';
import { NEW_KINDS, decisionText, kindText } from '../../features/cases/caseText';
import { useMoney } from '../../features/cases/useMoney';
import { useApiQuery } from '../../hooks/useApiQuery';
import { useDocumentTitle, useT } from '../../i18n';
import parts from '../../features/cases/Cases.module.css';
import styles from './Admin.module.css';

const KINDS = [...NEW_KINDS, 'completion_contested', 'no_show_contested', 'cancellation_fault'];

export default function AdminCases() {
  const { t, te } = useT();
  const navigate = useNavigate();
  const money = useMoney();
  useDocumentTitle(t('cases.admin.title'));
  const [status, setStatus] = useState('open');
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(1);
  const { data, error, reload } = useApiQuery('/admin/cases', { status, ...(kind ? { kind } : {}), page: String(page) });
  const filter = (set) => (e) => { set(e.target.value); setPage(1); };
  const closedWords = (c) => (c.decision ? decisionText(t, money, c.decision) : t('cases.state.withdrawn'));
  const columns = [
    { key: 'code', header: t('cases.admin.column.code'), render: (c) => <span className="tabular" dir="ltr">{c.code}</span>, sub: (c) => <span className="tabular" dir="ltr">{c.bookingCode}</span> },
    { key: 'kind', header: t('cases.admin.column.kind'), minWidth: '12rem', render: (c) => kindText(t, c.kind), sub: (c) => (c.status === 'open' ? null : closedWords(c)) },
    { key: 'people', header: t('cases.admin.column.people'), render: (c) => c.worker.name, sub: (c) => <span dir="auto">{c.customer.name}</span> },
    { key: 'turn', header: t('cases.admin.column.turn'), render: (c) => <strong>{t(`cases.admin.turn.${c.unfinished ? 'unfinished' : c.mustAct ?? 'closed'}`)}</strong> },
    { key: 'waiting', header: t('cases.admin.column.waiting'), render: (c) => (c.status === 'open' ? <WaitingBadge since={c.openedAt} /> : t('common.empty')) },
  ];
  return (
    <div>
      <PageHeader title={t('cases.admin.title')} description={t('cases.admin.lead')} />
      {data?.counts.oldWithoutCase > 0 && <div className={parts.above}><Alert tone="info">{t('cases.admin.old', { count: data.counts.oldWithoutCase })} <Link to="/admin/disputes">{t('cases.admin.oldLink')}</Link></Alert></div>}
      <div className={styles.filters}>
        <Select label={t('cases.admin.status.label')} value={status} onChange={filter(setStatus)} options={['open', 'closed', 'all'].map((s) => ({ value: s, label: t(`cases.admin.status.${s}`) }))} />
        <Select label={t('cases.admin.kindLabel')} value={kind} onChange={filter(setKind)} options={[{ value: '', label: t('cases.admin.allKinds') }, ...KINDS.map((k) => ({ value: k, label: kindText(t, k) }))]} />
      </div>
      {error && <Alert tone="danger" action={<Button size="sm" variant="secondary" onClick={reload}>{t('common.tryAgain')}</Button>}>{te(error)}</Alert>}
      {!data && !error && <Skeleton variant="block" height={240} />}
      {data && (
        <>
          <p className={styles.count} aria-live="polite">{t('cases.admin.count', { open: data.counts.open, ready: data.counts.ready })}</p>
          <DataTable caption={t('cases.admin.title')} columns={columns} rows={data.cases} rowKey={(c) => c._id} rowLabel={(c) => t('cases.admin.openCase', { code: c.code })}
            onRowClick={(c) => navigate(`/admin/cases/${c._id}`, { state: { list: data.cases.map((x) => x._id) } })}
            empty={<EmptyState art="all-done" headingLevel={2} title={t('cases.admin.empty')} description={t('cases.admin.emptyText')} />} />
          <Pagination page={data.page} pages={Math.max(1, Math.ceil(data.total / data.limit))} onChange={setPage} />
        </>
      )}
    </div>
  );
}
