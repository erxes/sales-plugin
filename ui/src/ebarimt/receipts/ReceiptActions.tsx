import { IconReceiptRefund, IconSend } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Spinner, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useMe } from '../../lib/me.ts';
import { useMutationHandlers } from '../../lib/mutations.ts';
import type { ReceiptDetail } from '../../lib/types.ts';
import { orpc } from '../../orpc.ts';

/** Sends a failed receipt again, or returns an issued one at PosAPI; both ask first. */
export const ReceiptActions = ({ receipt }: { receipt: ReceiptDetail }) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const { confirm } = useConfirm();
  const handlers = useMutationHandlers([orpc.ebarimt.key()]);
  const resend = useMutation(orpc.ebarimt.resend.mutationOptions(handlers));
  const returnReceipt = useMutation(orpc.ebarimt.returnReceipt.mutationOptions(handlers));

  if (!me.can('ebarimt.manage') || receipt.kind !== 'put') return null;

  if (receipt.status === 'failed') {
    return (
      <Button
        size="sm"
        variant="outline"
        disabled={resend.isPending}
        onClick={() =>
          void confirm({
            message: t('resend-confirm', 'Send this receipt to eBarimt again?'),
          }).then(() => resend.mutate({ id: receipt.id }))
        }
      >
        {resend.isPending ? <Spinner size="sm" /> : <IconSend className="size-4" />}
        {t('resend', 'Send again')}
      </Button>
    );
  }

  if (receipt.status !== 'success' || receipt.inactiveAt) return null;

  return (
    <Button
      size="sm"
      variant="destructive"
      disabled={returnReceipt.isPending}
      onClick={() =>
        void confirm({
          message: t(
            'return-receipt-confirm',
            'Return this receipt? eBarimt cancels it, and this cannot be undone.',
          ),
        }).then(() => returnReceipt.mutate({ id: receipt.id }))
      }
    >
      {returnReceipt.isPending ? <Spinner size="sm" /> : <IconReceiptRefund className="size-4" />}
      {t('return-receipt', 'Return receipt')}
    </Button>
  );
};
