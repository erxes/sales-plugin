import { IconChevronDown } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import {
  Button,
  fromAmountInput,
  Input,
  Popover,
  toAmountInput,
  useConfirm,
  useMoney,
} from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { DealDetail, DealLine } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { PaymentRates, RateRows, UseTodaysRate } from './DealRates.tsx';
import { grossOf } from './lineDraft.ts';

const sum = (rows: DealLine[], pick: (line: DealLine) => number) =>
  rows.reduce((total, line) => total + pick(line), 0);

/** A percent typed in a box, within 0–100; "10%" reads as 10. */
const percentOf = (text: string) =>
  Math.min(100, Math.max(0, Number(text.replace('%', '').trim()) || 0));

/** A currency's lines summed, as the breakdown shows them. */
const sumsOf = (lines: DealLine[], currency: string) => {
  const own = lines.filter((line) => line.currency === currency);
  const used = own.filter((line) => line.used);

  // The percent every used line shares, when they share one.
  const shared = (pick: (line: DealLine) => number) => {
    const values = new Set(used.filter((line) => !line.bonus).map(pick));

    return values.size === 1 ? [...values][0] : undefined;
  };

  return {
    gross: sum(used, grossOf),
    manual: sum(used, (line) => line.manualDiscount),
    pricing: sum(used, (line) => line.pricingDiscount),
    coupon: sum(used, (line) => line.couponDiscount),
    voucher: sum(used, (line) => line.voucherDiscount),
    tax: sum(used, (line) => line.tax),
    total: sum(used, (line) => line.amount),
    unused: sum(
      own.filter((line) => !line.used),
      (line) => line.amount,
    ),
    discountPercent: shared((line) => line.discountPercent),
    taxPercent: shared((line) => line.taxPercent),
  };
};

type Sums = ReturnType<typeof sumsOf>;

/** What changing every line at once refetches: the deal, its board, its coupon and vouchers. */
const LINE_KEYS = [orpc.deals.key(), orpc.stages.key(), orpc.coupons.key(), orpc.vouchers.key()];

/** `dealLines.adjust`, refetching what follows the lines. */
const useAdjust = () =>
  useMutation(orpc.dealLines.adjust.mutationOptions(useMutationHandlers(LINE_KEYS)));

/** A box that changes every line at once: typed, then Enter or leaving it applies. */
const AdjustInput = ({
  value,
  label,
  placeholder,
  wide,
  disabled,
  onApply,
}: {
  value: string;
  label: string;
  placeholder: string;
  wide?: boolean;
  disabled: boolean;
  onApply: (text: string) => void;
}) => {
  const [draft, setDraft] = useState<string | null>(null);

  const apply = () => {
    if (draft !== null && draft.trim() !== value) onApply(draft.trim());

    setDraft(null);
  };

  return (
    <Input
      inputMode="decimal"
      className={wide ? 'h-7 w-28 text-right' : 'h-7 w-16 text-right'}
      aria-label={label}
      placeholder={placeholder}
      disabled={disabled}
      value={draft ?? value}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={apply}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          apply();
        }

        if (event.key === 'Escape') setDraft(null);
      }}
    />
  );
};

/** One figure of the breakdown: label, then what it adds or takes off. */
const Row = ({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children?: ReactNode;
}) => (
  <div className="flex items-center justify-between gap-3">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="flex items-center gap-2">
      {children}
      <span className="tabular-nums">{value}</span>
    </dd>
  </div>
);

/** The member's own discount on every used line, as a percent of each or one amount spread. */
const DiscountInputs = ({
  deal,
  currency,
  sums,
}: {
  deal: DealDetail;
  currency: string;
  sums: Sums;
}) => {
  const { t } = useTranslation('sales');
  const adjust = useAdjust();

  return (
    <>
      <AdjustInput
        label={t('discount-percent-all', 'Discount % on every line in {{currency}}', { currency })}
        placeholder="%"
        disabled={adjust.isPending}
        value={sums.discountPercent ? String(sums.discountPercent) : ''}
        onApply={(text) =>
          adjust.mutate({ dealId: deal.id, currency, discountPercent: percentOf(text) })
        }
      />
      <AdjustInput
        wide
        label={t('discount-amount-all', 'Discount spread over the lines in {{currency}}', {
          currency,
        })}
        placeholder={t('amount', 'Amount')}
        disabled={adjust.isPending}
        value={sums.manual ? toAmountInput(sums.manual, currency) : ''}
        onApply={(text) =>
          adjust.mutate({
            dealId: deal.id,
            currency,
            discountAmount: Math.max(0, fromAmountInput(text.replaceAll(',', '') || '0', currency)),
          })
        }
      />
    </>
  );
};

/** The tax percent of every used line in the currency. */
const TaxInput = ({ deal, currency, sums }: { deal: DealDetail; currency: string; sums: Sums }) => {
  const { t } = useTranslation('sales');
  const adjust = useAdjust();

  return (
    <AdjustInput
      label={t('tax-percent-all', 'Tax % on every line in {{currency}}', { currency })}
      placeholder="%"
      disabled={adjust.isPending}
      value={sums.taxPercent === undefined ? '' : String(sums.taxPercent)}
      onApply={(text) => adjust.mutate({ dealId: deal.id, currency, taxPercent: percentOf(text) })}
    />
  );
};

/**
 * One currency's figures: its lines' prices, each discount, tax, total and unused. A member who
 * may change the deal sets their own discount and the tax percent of every used line in it.
 */
const CurrencyFigures = ({
  deal,
  currency,
  editable,
}: {
  deal: DealDetail;
  currency: string;
  editable: boolean;
}) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const sums = sumsOf(deal.lines, currency);

  // The currency names its figures from outside the list: a `dl` holds only terms and values.
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <span className="text-xs font-semibold uppercase text-accent-foreground">{currency}</span>
      <dl className="flex flex-col gap-1.5">
        <Row label={t('subtotal', 'Subtotal')} value={money(sums.gross, currency)} />
        <Row label={t('manual-discount', 'Manual discount')} value={money(-sums.manual, currency)}>
          {editable && <DiscountInputs deal={deal} currency={currency} sums={sums} />}
        </Row>
        {sums.pricing > 0 && (
          <Row
            label={t('plan-discounts', 'Pricing plans')}
            value={money(-sums.pricing, currency)}
          />
        )}
        {sums.coupon > 0 && (
          <Row label={t('coupon-discount', 'Coupon')} value={money(-sums.coupon, currency)} />
        )}
        {sums.voucher > 0 && (
          <Row label={t('voucher-discount', 'Vouchers')} value={money(-sums.voucher, currency)} />
        )}
        <Row label={t('tax', 'Tax')} value={money(sums.tax, currency)}>
          {editable && <TaxInput deal={deal} currency={currency} sums={sums} />}
        </Row>
        <div className="flex justify-between gap-3 border-t pt-1.5 font-medium">
          <dt>{t('total', 'Total')}</dt>
          <dd className="tabular-nums">{money(sums.total, currency)}</dd>
        </div>
        {sums.unused > 0 && (
          <Row label={t('unused', 'Unused')} value={money(sums.unused, currency)} />
        )}
        {currency !== deal.currency && <RateRows deal={deal} currency={currency} />}
      </dl>
    </div>
  );
};

/** Takes VAT out of the prices that still have it in, after a confirm. */
const ApplyVat = ({ deal }: { deal: DealDetail }) => {
  const { t } = useTranslation('sales');
  const { confirm } = useConfirm();
  const [percent, setPercent] = useState('10');
  const lines = deal.lines.filter((line) => !line.vatApplied && !line.bonus);
  const value = Number(percent);

  const apply = useMutation(
    orpc.dealLines.applyVat.mutationOptions(useMutationHandlers(LINE_KEYS)),
  );

  return (
    <div className="flex items-center gap-2 border-t pt-3 text-sm">
      <span className="flex-1 text-muted-foreground">
        {t('vat-in-prices', 'VAT in the prices')}
      </span>
      <Input
        inputMode="decimal"
        className="h-7 w-16 text-right"
        aria-label={t('vat-percent', 'VAT %')}
        value={percent}
        onChange={(event) => setPercent(event.target.value)}
      />
      <span className="text-muted-foreground">%</span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={apply.isPending || lines.length === 0 || !(value > 0 && value <= 100)}
        onClick={() =>
          void confirm({
            message: t(
              'confirm-apply-vat',
              'Take {{percent}}% VAT out of the price of {{count}} lines?',
              { percent: value, count: lines.length },
            ),
          }).then(() => apply.mutate({ dealId: deal.id, percent: value }))
        }
      >
        {t('apply', 'Apply')}
      </Button>
    </div>
  );
};

/**
 * How each currency's total is made, and another currency's rate, with the figures that change
 * every line at once; an open deal takes today's rates on a member's word.
 */
export const Breakdown = ({
  deal,
  currencies,
  disabled,
}: {
  deal: DealDetail;
  currencies: string[];
  disabled: boolean;
}) => {
  const { t } = useTranslation('sales');
  const me = useMe();

  return (
    <Popover>
      <Popover.Trigger render={<Button variant="ghost" size="xs" tone="muted" />}>
        {t('breakdown', 'Breakdown')}
        <IconChevronDown />
      </Popover.Trigger>
      <Popover.Content align="start" className="w-96" aria-label={t('breakdown', 'Breakdown')}>
        <div className="flex flex-col gap-4">
          {currencies.map((currency) => (
            <CurrencyFigures key={currency} deal={deal} currency={currency} editable={!disabled} />
          ))}
          <PaymentRates deal={deal} />
          {!disabled && me.can('deal.change_prices') && <ApplyVat deal={deal} />}
          {!disabled &&
            me.can('deal.change_prices') &&
            deal.probability !== 'won' &&
            deal.probability !== 'lost' && <UseTodaysRate deal={deal} />}
        </div>
      </Popover.Content>
    </Popover>
  );
};
