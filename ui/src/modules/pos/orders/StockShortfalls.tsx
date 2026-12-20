import { useMutation, useQuery } from '@tanstack/react-query';
import { Alert, Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { orpc } from '~/orpc.ts';

/**
 * Goods the POS's orders left below zero in erxes: its till sold while erxes could not be
 * reached. Each stays until a member who manages the POS dismisses it.
 */
export const StockShortfalls = ({ posId }: { posId: string }) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const canSee = me.sees('pos.view');

  const shortfalls = useQuery({
    ...orpc.posStockShortfalls.list.queryOptions({ input: { posId } }),
    enabled: canSee,
  });

  const handlers = useMutationHandlers([orpc.posStockShortfalls.key()]);
  const dismiss = useMutation(orpc.posStockShortfalls.dismiss.mutationOptions(handlers));

  if (!canSee || !shortfalls.data?.length) return null;

  return (
    <Alert variant="warning">
      <Alert.Title>{t('stock-below-zero', 'Stock below zero')}</Alert.Title>
      <Alert.Description>
        <p>
          {t(
            'stock-below-zero-hint',
            'The till sold these while erxes could not be reached. Count the shelf and receive what is there.',
          )}
        </p>
        <ul className="mt-2 flex flex-col gap-1">
          {shortfalls.data.map((shortfall) => (
            <li key={shortfall.id} className="flex items-center justify-between gap-2">
              <span>
                {t('stock-short-line', '{{name}}: {{short}} short, order {{number}}', {
                  name: shortfall.name,
                  short: shortfall.short,
                  number: shortfall.orderNumber,
                })}
              </span>
              {me.can('pos.manage') && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={dismiss.isPending}
                  onClick={() => dismiss.mutate({ id: shortfall.id })}
                >
                  {t('dismiss', 'Dismiss')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Alert.Description>
    </Alert>
  );
};
