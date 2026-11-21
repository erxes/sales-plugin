import { IconPlus, IconTicket, IconX } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Badge, Button, Input, Popover, useMoney } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { DealDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

/** Type a code and Apply: its discount comes off the lines it covers. */
const CouponForm = ({ deal, onDone }: { deal: DealDetail; onDone: () => void }) => {
  const { t } = useTranslation('sales');
  const [code, setCode] = useState('');

  const set = useMutation(
    orpc.coupons.setOnDeal.mutationOptions(
      useMutationHandlers([orpc.coupons.key(), orpc.deals.key(), orpc.stages.key()], onDone),
    ),
  );

  return (
    <form
      className="flex gap-2 p-3"
      onSubmit={(event) => {
        event.preventDefault();

        if (code.trim()) set.mutate({ dealId: deal.id, code: code.trim() });
      }}
    >
      <Input
        value={code}
        aria-label={t('coupon-code', 'Coupon code')}
        placeholder={t('coupon-code-placeholder', 'Type a coupon code')}
        onChange={(event) => setCode(event.target.value)}
      />
      <Button type="submit" disabled={set.isPending || !code.trim()}>
        {t('apply', 'Apply')}
      </Button>
    </form>
  );
};

/**
 * The deal's coupon in its totals bar: "+ Coupon" opens a box for a code; an applied coupon
 * shows its code and what it takes off, and ✕ takes it off. Once the deal is won it is used and
 * stays.
 */
export const DealCoupon = ({ deal, disabled }: { deal: DealDetail; disabled: boolean }) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const [open, setOpen] = useState(false);
  const coupon = useQuery(orpc.coupons.ofDeal.queryOptions({ input: { dealId: deal.id } }));

  const remove = useMutation(
    orpc.coupons.setOnDeal.mutationOptions(
      useMutationHandlers([orpc.coupons.key(), orpc.deals.key(), orpc.stages.key()]),
    ),
  );

  const current = coupon.data;

  if (current) {
    return (
      <span className="flex items-center gap-1.5 text-xs">
        <IconTicket className="size-4 text-muted-foreground" aria-hidden="true" />
        <span className="font-mono font-medium">{current.code}</span>
        <span className="text-muted-foreground tabular-nums">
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
              className="size-6"
              disabled={remove.isPending}
              aria-label={t('remove-coupon', 'Take the coupon off')}
              onClick={() => remove.mutate({ dealId: deal.id, code: null })}
            >
              <IconX />
            </Button>
          )
        )}
      </span>
    );
  }

  if (disabled) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={<Button variant="ghost" size="xs" tone="muted" />}>
        <IconPlus />
        {t('coupon', 'Coupon')}
      </Popover.Trigger>
      <Popover.Content variant="flush" align="start" className="w-80">
        <CouponForm deal={deal} onDone={() => setOpen(false)} />
      </Popover.Content>
    </Popover>
  );
};
