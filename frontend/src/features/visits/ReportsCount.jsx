// The number of safety reports that nobody has read yet, next to "Safety reports" in the admin's menu. Asked again on every page change.
import { useLocation } from 'react-router-dom';
import { Badge } from '../../components/ui';
import { useApiQuery } from '../../hooks/useApiQuery';
import { useT } from '../../i18n';

export default function ReportsCount() {
  const { t } = useT();
  const { pathname } = useLocation();
  const count = useApiQuery('/admin/safety-reports', { status: 'open' }, { refreshKey: pathname, keepPrevious: true }).data?.open ?? 0;
  if (!count) return null;
  return <span data-testid="reports-count"><Badge tone="danger"><span aria-hidden="true">{count}</span><span className="visually-hidden">{t('visits.admin.count', { count })}</span></Badge></span>;
}
