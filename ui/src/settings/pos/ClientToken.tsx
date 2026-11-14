import { IconKey } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Spinner, useConfirm } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDates } from '../../lib/format.ts';
import { useMutationHandlers } from '../../lib/mutations.ts';
import { orpc } from '../../orpc.ts';
import { TokenDialog } from './TokenDialog.tsx';

/** When the POS app's token was issued, and a new one that replaces it. */
export const ClientToken = ({ posId }: { posId: string }) => {
  const dates = useDates();
  const { t } = useTranslation('sales');
  const list = useQuery(orpc.pos.list.queryOptions({ input: {} }));
  const issuedAt = list.data?.find((one) => one.id === posId)?.tokenIssuedAt;
  const { confirm } = useConfirm();
  const [token, setToken] = useState<string | null>(null);

  const issue = useMutation(
    orpc.pos.issueClientToken.mutationOptions(useMutationHandlers([orpc.pos.key()])),
  );

  return (
    <section className="flex max-w-2xl flex-col items-start gap-3">
      <p className="text-sm text-muted-foreground">
        {issuedAt
          ? t('token-issued', 'The POS app signs in with a token issued on {{date}}.', {
              date: dates.date(issuedAt),
            })
          : t('token-none', 'This POS has no token, so no POS app can sign in.')}
      </p>
      <Button
        variant="outline"
        disabled={issue.isPending}
        onClick={() =>
          void confirm({
            message: t(
              'issue-token-confirm',
              'Issue a new token? The POS app signed in with the old one must be set up again.',
            ),
          }).then(() =>
            issue.mutate({ id: posId }, { onSuccess: (issued) => setToken(issued.token) }),
          )
        }
      >
        {issue.isPending ? <Spinner size="sm" /> : <IconKey className="size-4" />}
        {t('issue-token', 'Issue new token')}
      </Button>
      {token && <TokenDialog token={token} onClose={() => setToken(null)} />}
    </section>
  );
};
