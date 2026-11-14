import { Badge } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Receipt, ReceiptStatus } from '../lib/types.ts';
import { useEbarimtLabels } from './labels.ts';

const VARIANTS = {
  success: 'success',
  failed: 'destructive',
  pending: 'info',
  unsent: 'muted',
} as const satisfies Record<ReceiptStatus, string>;

/** The receipt's status; a returned or replaced one reads "Inactive". */
export const StatusBadge = ({ receipt }: { receipt: Pick<Receipt, 'status' | 'inactiveAt'> }) => {
  const { t } = useTranslation('sales');
  const labels = useEbarimtLabels();

  if (receipt.inactiveAt) {
    return <Badge variant="secondary">{t('receipt-inactive', 'Inactive')}</Badge>;
  }

  return <Badge variant={VARIANTS[receipt.status]}>{labels.status[receipt.status]}</Badge>;
};
