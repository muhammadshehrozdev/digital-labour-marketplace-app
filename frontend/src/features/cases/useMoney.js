import { useT } from '../../i18n';
import { rupees } from '../wage/wageText';

// n -> "Rs 2,500" in the website language
export function useMoney() {
  const { t, formatNumber } = useT();
  return (n) => rupees(t, formatNumber, n);
}
