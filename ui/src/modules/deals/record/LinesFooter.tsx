import { IconChevronDown, IconChevronUp } from '@tabler/icons-react';
import { Button, Kbd, usePageHotkey, useMoney } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { DealDetail } from '~/lib/types.ts';
import { DealCoupon } from '@/loyalty/coupons/DealCoupon.tsx';
import { DealPointsHint } from '@/loyalty/scores/DealPointsHint.tsx';
import { DealVoucher } from '@/loyalty/vouchers/DealVoucher.tsx';
import { Breakdown } from './Breakdown.tsx';
import { balanceOf, savedPaidOf, totalsOf } from './payDraft.ts';

/** One figure of the totals: its label small above, an amount per currency under it. */
const Figure = ({
  label,
  amounts,
  due,
}: {
  label: string;
  amounts: [string, number][];
  /** A balance: what is still owed shows in the warning colour. */
  due?: boolean;
}) => {
  const money = useMoney();

  return (
    <div className="flex flex-col items-end">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      {amounts.map(([currency, amount]) => (
        <dd
          key={currency}
          className={
            due && amount > 0
              ? 'text-base font-semibold tabular-nums text-warning-text'
              : 'text-base font-semibold tabular-nums'
          }
        >
          {money(amount, currency)}
        </dd>
      ))}
    </div>
  );
};

/**
 * Opens and closes the pay area below; `$` does the same. It reads Pay while something is owed,
 * and Payments once all is paid, for changing what was paid. While the pay area is open it reads
 * Close, in outline, so the pay area's own confirm stays the one primary button.
 */
const PayToggle = ({
  owed,
  paying,
  onPaying,
}: {
  owed: boolean;
  paying: boolean;
  onPaying: (paying: boolean) => void;
}) => {
  const { t } = useTranslation('sales');

  if (paying) {
    return (
      <Button variant="outline" aria-expanded onClick={() => onPaying(false)}>
        {t('close', 'Close')}
        <IconChevronUp />
        <Kbd>$</Kbd>
      </Button>
    );
  }

  return (
    <Button aria-expanded={false} onClick={() => onPaying(true)}>
      {owed ? t('pay', 'Pay') : t('payments', 'Payments')}
      <IconChevronDown />
      <Kbd variant="foreground">$</Kbd>
    </Button>
  );
};

/**
 * Under the lines, one row: the breakdown, coupon and vouchers on the left; total, paid and
 * balance in each currency on the right, then Pay, which opens the pay area below and then reads
 * Close.
 */
export const LinesFooter = ({
  deal,
  disabled,
  paying,
  onPaying,
}: {
  deal: DealDetail;
  disabled: boolean;
  paying: boolean;
  onPaying: (paying: boolean) => void;
}) => {
  const { t } = useTranslation('sales');
  const totals = totalsOf(deal);
  const paid = savedPaidOf(deal);
  const currencies = [...new Set([...totals.keys(), ...paid.keys()])];

  const amountsOf = (sums: Map<string, number>) =>
    currencies.map((currency): [string, number] => [currency, sums.get(currency) ?? 0]);

  usePageHotkey('$', () => onPaying(!paying), { useKey: true, when: () => !disabled });

  const balance = amountsOf(balanceOf(totals, paid));

  return (
    <div className="flex flex-wrap items-end justify-between gap-3 border-t px-3 py-3">
      <div className="flex flex-wrap items-center gap-1">
        <Breakdown deal={deal} currencies={[...totals.keys()]} disabled={disabled} />
        <DealCoupon deal={deal} disabled={disabled} />
        <DealVoucher deal={deal} disabled={disabled} />
        <DealPointsHint deal={deal} />
      </div>
      {/* Kept at the right when the row wraps, beside the balance it pays; in a narrow panel
          Pay wraps under the figures instead of running past the edge. */}
      <div className="ml-auto flex flex-wrap items-end justify-end gap-x-5 gap-y-2">
        <dl className="flex items-end gap-x-5">
          <Figure label={t('total', 'Total')} amounts={amountsOf(totals)} />
          <Figure label={t('paid', 'Paid')} amounts={amountsOf(paid)} />
          <Figure label={t('balance', 'Balance')} amounts={balance} due />
        </dl>
        {(paying || !disabled) && (
          <PayToggle
            owed={balance.some(([, amount]) => amount > 0)}
            paying={paying}
            onPaying={onPaying}
          />
        )}
      </div>
    </div>
  );
};
