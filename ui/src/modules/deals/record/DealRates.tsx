import { useMutation } from '@tanstack/react-query';
import { Button, useConfirm, useFormat, useMoney } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { DealDetail, DealRate } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

// The rates a deal holds for its other currencies, in its breakdown.

/** What a new rate refetches: the deal, its board and the points it earns. */
const RATE_KEYS = [orpc.deals.key(), orpc.stages.key(), orpc.loyaltyPoints.key()];

/** A rate's day, `YYYY-MM-DD`, as a local date: midnight in UTC would show the day before here. */
const dayOf = (day: string) => new Date(`${day}T00:00`);

/** "1 USD = 3450.5 MNT, from Nov 20, 2026": a rate the deal holds, as its breakdown reads it. */
const useRateText = () => {
  const { t } = useTranslation('sales');
  const format = useFormat();

  return (held: DealRate) =>
    t('rate-of', '1 {{currency}} = {{rate}} {{base}}, from {{date}}', {
      currency: held.currency,
      // As core keeps it: a small currency's rate has more decimals than a number shows.
      rate: String(held.rate),
      base: held.baseCurrency,
      date: format.date(dayOf(held.rateDate)),
    });
};

/**
 * Under a currency's figures: the deal's rate for it and its day, and what its used lines come to
 * in the deal's currency; or that the deal holds no rate for it yet.
 */
export const RateRows = ({ deal, currency }: { deal: DealDetail; currency: string }) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const rateText = useRateText();
  const held = deal.rates.find((rate) => rate.currency === currency);

  if (!held) {
    return (
      <div className="flex justify-between gap-3 text-warning-text">
        <dt>{t('rate', 'Rate')}</dt>
        <dd>{t('no-rate-yet', 'None yet: these lines count once the deal takes today’s')}</dd>
      </div>
    );
  }

  const inDeal = deal.lines
    .filter((line) => line.used && line.currency === currency)
    .reduce((sum, line) => sum + (line.baseAmount ?? 0), 0);

  return (
    <>
      <div className="flex justify-between gap-3">
        <dt className="text-muted-foreground">{t('rate', 'Rate')}</dt>
        <dd className="tabular-nums">{rateText(held)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-muted-foreground">
          {t('total-in', 'Total in {{currency}}', { currency: deal.currency })}
        </dt>
        <dd className="tabular-nums">{money(inDeal, deal.currency)}</dd>
      </div>
    </>
  );
};

/** The rates the deal holds for currencies only its payments are in. */
export const PaymentRates = ({ deal }: { deal: DealDetail }) => {
  const { t } = useTranslation('sales');
  const rateText = useRateText();
  const inLines = new Set(deal.lines.map((line) => line.currency));
  const rates = deal.rates.filter((rate) => !inLines.has(rate.currency));

  if (!rates.length) return null;

  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <span className="text-xs font-semibold uppercase text-accent-foreground">
        {t('payment-rates', 'Payments in other currencies')}
      </span>
      <dl className="flex flex-col gap-1.5">
        {rates.map((rate) => (
          <div key={rate.currency} className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{rate.currency}</dt>
            <dd className="tabular-nums">{rateText(rate)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
};

/** The other currencies the deal's lines and payments are in. */
const othersOf = (deal: DealDetail) => [
  ...new Set(
    [...deal.lines, ...deal.foreignPayments]
      .map((each) => each.currency)
      .filter((currency) => currency !== deal.currency),
  ),
];

/**
 * "Use today's rate", after a confirm: the organisation's rate today for each other currency the
 * deal's lines and payments are in, which they then count at.
 */
export const UseTodaysRate = ({ deal }: { deal: DealDetail }) => {
  const { t } = useTranslation('sales');
  const { confirm } = useConfirm();
  const others = othersOf(deal);

  const refresh = useMutation(
    orpc.dealRates.refresh.mutationOptions(useMutationHandlers(RATE_KEYS)),
  );

  if (!others.length) return null;

  return (
    <div className="flex items-center gap-2 border-t pt-3 text-sm">
      <span className="flex-1 text-muted-foreground">{t('exchange-rates', 'Exchange rates')}</span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={refresh.isPending}
        onClick={() =>
          void confirm({
            message: t(
              'confirm-todays-rate',
              'Use today’s rate for {{currencies}}? Their lines and payments count at it.',
              { currencies: others.join(', ') },
            ),
          }).then(() => refresh.mutate({ dealId: deal.id }))
        }
      >
        {t('use-todays-rate', 'Use today’s rate')}
      </Button>
    </div>
  );
};
