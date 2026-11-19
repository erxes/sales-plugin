import { IconTicket, IconX } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Badge, Button, Input, PanelSection, useMoney } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { DealDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

/**
 * The deal's coupon under its products: type a code and Apply, and its discount comes off the
 * lines it covers; ✕ takes it off. Once the deal is won the coupon is used and stays.
 */
export const DealCoupon = ({ deal, disabled }: { deal: DealDetail; disabled: boolean }) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const [code, setCode] = useState('');
  const coupon = useQuery(orpc.coupons.ofDeal.queryOptions({ input: { dealId: deal.id } }));

  const set = useMutation(
    orpc.coupons.setOnDeal.mutationOptions(
      useMutationHandlers([orpc.coupons.key(), orpc.deals.key(), orpc.stages.key()], () =>
        setCode(''),
      ),
    ),
  );

  const apply = () => {
    if (code.trim()) set.mutate({ dealId: deal.id, code: code.trim() });
  };

  const current = coupon.data;

  return (
    <PanelSection title={t('coupon', 'Coupon')}>
      {current ? (
        <div className="flex items-center gap-2 text-xs">
          <IconTicket className="size-4 text-muted-foreground" aria-hidden="true" />
          <span className="font-mono font-medium">{current.code}</span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground">
            {current.title} ·{' '}
            {current.kind === 'percent'
              ? `−${String(current.value)}%`
              : `−${money(current.value, deal.currency)}`}
          </span>
          {current.redeemed ? (
            <Badge variant="secondary">{t('coupon-used-when-won', 'Used')}</Badge>
          ) : (
            !disabled && (
              <Button
                variant="ghost"
                size="icon"
                disabled={set.isPending}
                aria-label={t('remove-coupon', 'Take the coupon off')}
                onClick={() => set.mutate({ dealId: deal.id, code: null })}
              >
                <IconX />
              </Button>
            )
          )}
        </div>
      ) : disabled ? (
        <span className="text-xs text-muted-foreground">{t('no-coupon', 'No coupon')}</span>
      ) : (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            apply();
          }}
        >
          <Input
            value={code}
            aria-label={t('coupon-code', 'Coupon code')}
            placeholder={t('coupon-code-placeholder', 'Type a coupon code')}
            onChange={(event) => setCode(event.target.value)}
          />
          <Button type="submit" variant="outline" disabled={set.isPending || !code.trim()}>
            {t('apply', 'Apply')}
          </Button>
        </form>
      )}
    </PanelSection>
  );
};
