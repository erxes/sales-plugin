import { useQuery } from '@tanstack/react-query';
import { Toggle, usePageHotkey } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useMe } from '~/lib/me.ts';
import type { DealDetail, PaymentType } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { usePointsLimit } from '@/loyalty/scores/PointsLimit.tsx';

/**
 * The payment types eBarimt counts the tax of earlier (a prepayment's), from the stage settings
 * of the deal's pipeline. Only a member who sees eBarimt's settings is told.
 */
const usePreTax = (deal: DealDetail) => {
  const sees = useMe().sees('ebarimt.view');

  const configs = useQuery({
    ...orpc.ebarimt.stageConfigs.queryOptions(),
    enabled: sees,
    staleTime: 60_000,
  });

  return new Set(
    (configs.data ?? [])
      .filter((config) => config.pipelineId === deal.pipelineId)
      .flatMap((config) => config.overrides.preTaxPaymentTypes ?? []),
  );
};

/** One way to pay: its title, its number key, and what it needs or does, under the title. */
const PayCard = ({
  deal,
  payment,
  index,
  pressed,
  preTax,
  onToggle,
}: {
  deal: DealDetail;
  payment: PaymentType;
  index: number;
  pressed: boolean;
  preTax: boolean;
  onToggle: (max?: number) => void;
}) => {
  const { t } = useTranslation('sales');
  const points = usePointsLimit(deal, payment.walletId);
  const noCustomer = !deal.customerId && !deal.companyId;

  const blocked =
    (payment.walletId && (!deal.customerId || points?.maxAmount === 0)) ||
    (payment.mustCustomer && noCustomer);

  const hints = [
    payment.online && t('pay-online', 'Online invoice'),
    preTax && t('pay-pre-tax', 'Tax counted earlier'),
    payment.skipEbarimt && t('pay-no-receipt', 'No receipt'),
    payment.notSplit && t('pay-alone', 'Pays alone'),
    payment.requireCode && t('pay-needs-code', 'Needs the customer’s code'),
    (payment.mustCustomer === true || Boolean(payment.walletId)) &&
      noCustomer &&
      t('pay-no-customer', 'No customer chosen'),
    payment.walletId && deal.customerId && points?.hint,
  ].filter(Boolean);

  const toggle = () => {
    if (pressed || !blocked) onToggle(points?.maxAmount);
  };

  // Its number key presses it, as a click does; keys past 9 are none.
  usePageHotkey(String(index + 1), toggle, { when: () => index < 9 });

  return (
    <Toggle
      variant="outline"
      pressed={pressed}
      disabled={!pressed && Boolean(blocked)}
      aria-keyshortcuts={index < 9 ? String(index + 1) : undefined}
      className="h-auto min-h-16 w-full flex-col items-stretch justify-start"
      onPressedChange={toggle}
    >
      <span className="flex w-full items-start justify-between gap-2 py-2 text-left">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate font-semibold text-foreground">{payment.title}</span>
          {hints.map((hint) => (
            <span key={String(hint)} className="text-xs font-normal">
              {hint}
            </span>
          ))}
        </span>
        {index < 9 && (
          <span aria-hidden="true" className="text-xs font-normal">
            {index + 1}
          </span>
        )}
      </span>
    </Toggle>
  );
};

/**
 * A card per way to pay; a card is pressed while a payment of its type is on the deal. The
 * number keys 1–9 press the first nine.
 */
export const PayCards = ({
  deal,
  types,
  isPressed,
  onToggle,
}: {
  deal: DealDetail;
  types: PaymentType[];
  isPressed: (type: string) => boolean;
  onToggle: (payment: PaymentType, max?: number) => void;
}) => {
  const preTax = usePreTax(deal);

  return (
    <div className="@container">
      <div className="grid grid-cols-2 gap-2 @md:grid-cols-3 @3xl:grid-cols-6">
        {types.map((payment, index) => (
          <PayCard
            key={payment.type}
            deal={deal}
            payment={payment}
            index={index}
            pressed={isPressed(payment.type)}
            preTax={preTax.has(payment.type)}
            onToggle={(max) => onToggle(payment, max)}
          />
        ))}
      </div>
    </div>
  );
};
