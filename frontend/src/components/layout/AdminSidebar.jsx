import { NavLink } from 'react-router-dom';
import { ClipboardList, ClipboardPen, FileCheck2, FileDown, Flag, Gavel, HandCoins, LayoutDashboard, MessageCircleQuestion, MessageSquareQuote, MessagesSquare, NotebookText, ScrollText, ShieldAlert, ShieldCheck, Stamp, Users } from 'lucide-react';
import { useT } from '../../i18n';
import ReportsCount from '../../features/visits/ReportsCount';
import styles from './AdminSidebar.module.css';

const LINKS = [
  { to: '/admin', label: 'admin.nav.overview', icon: LayoutDashboard, end: true },
  { to: '/admin/identity', label: 'admin.nav.identity', icon: ShieldCheck },
  { to: '/admin/evidence', label: 'admin.nav.evidence', icon: FileCheck2 },
  // Module 4
  { to: '/admin/bookings', label: 'adminm4.nav.bookings', icon: ClipboardList },
  // Module 9: the cases; the old page stays for disputes without a case
  { to: '/admin/cases', label: 'cases.admin.nav', icon: MessageCircleQuestion },
  // Module 10: with the number of reports that nobody has read
  { to: '/admin/safety', label: 'visits.admin.nav', icon: ShieldAlert, count: true },
  { to: '/admin/disputes', label: 'adminm4.nav.disputes', icon: Gavel },
  { to: '/admin/reviews', label: 'adminm4.nav.reviews', icon: MessagesSquare },
  { to: '/admin/flags', label: 'adminm4.nav.flags', icon: Flag },
  // Module 5
  { to: '/admin/payments', label: 'wage.admin.nav.payments', icon: HandCoins },
  { to: '/admin/price-guide', label: 'wage.admin.nav.guide', icon: NotebookText },
  // Module 6
  { to: '/admin/job-requests', label: 'jobs.admin.nav', icon: ClipboardPen },
  // Module 8
  { to: '/admin/records', label: 'record.admin.nav', icon: Stamp },
  { to: '/admin/users', label: 'admin.nav.users', icon: Users },
  { to: '/admin/audit', label: 'admin.nav.audit', icon: ScrollText },
  { to: '/admin/templates', label: 'admin.nav.templates', icon: MessageSquareQuote },
  { to: '/admin/exports', label: 'admin.nav.exports', icon: FileDown },
];

export default function AdminSidebar() {
  const { t } = useT();
  return (
    <nav aria-label={t('admin.nav.label')} className={styles.sidebar}>
      {LINKS.map(({ to, label, icon: Icon, end, count }) => (
        <NavLink key={to} to={to} end={end} className={({ isActive }) => [styles.link, isActive && styles.active].filter(Boolean).join(' ')}>
          <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
          {t(label)}
          {count && <ReportsCount />}
        </NavLink>
      ))}
    </nav>
  );
}
