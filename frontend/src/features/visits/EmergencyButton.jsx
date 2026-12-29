// The red button to the emergency page. booking: its area and city go into the ready text for the family (only in the memory of the browser).
import { Siren } from 'lucide-react';
import { Button } from '../../components/ui';
import { useT } from '../../i18n';

export default function EmergencyButton({ booking, size = 'md' }) {
  const { t } = useT();
  return <Button to="/emergency" state={booking ? { area: booking.area, city: booking.city } : undefined} variant="danger" size={size} icon={Siren}>{t('safety.emergency.title')}</Button>;
}
