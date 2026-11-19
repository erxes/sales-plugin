import { useMutation, useQuery } from '@tanstack/react-query';
import { fromAmountInput, Input, PanelSection, toAmountInput, useMoney } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { DealDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { usePoints } from '../labels.ts';

type PaymentType = { type: string; title: string; scoreCampaignId?: string | null };

/** How much of the deal a points payment may pay, and the balance behind it. */
const PointsLimit = ({ deal, campaignId }: { deal: DealDetail; campaignId: string }) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const points = usePoints();
  const customerId = deal.customerId;

  const limit = useQuery({
    ...orpc.scoreCampaigns.spendLimit.queryOptions({
      input: {
        ownerType: 'customer',
        ownerId: customerId ?? '',
        campaignId,
        totalAmount: deal.totalAmount,
        target: { targetType: 'deal', targetId: deal.id },
      },
    }),
    enabled: Boolean(customerId),
  });

  if (!customerId) {
    return (
      <span className="text-muted-foreground">
        {t('attach-customer-for-points', 'Attach a customer to pay with points')}
      </span>
    );
  }

  if (!limit.data) return null;

  const { balance, maxAmount, blocked } = limit.data;

  return (
    <span className="text-muted-foreground">
      {blocked === 'frozen'
        ? t('account-frozen', 'The account is frozen')
        : t('points-limit', 'Up to {{amount}} · {{points}} points', {
            amount: money(maxAmount, deal.currency),
            points: points(balance),
          })}
    </span>
  );
};

/** One way to pay: its amount, saved when the box loses focus. */
const PaymentRow = ({
  deal,
  payment,
  disabled,
  onSave,
}: {
  deal: DealDetail;
  payment: PaymentType;
  disabled: boolean;
  onSave: (type: string, amount: number) => void;
}) => {
  const saved = deal.payments[payment.type] ?? 0;
  const [draft, setDraft] = useState(() => (saved ? toAmountInput(saved, deal.currency) : ''));

  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-32 truncate font-medium text-accent-foreground">{payment.title}</span>
      <Input
        type="number"
        min={0}
        step="any"
        className="h-7 w-36"
        aria-label={payment.title}
        disabled={disabled}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          const amount = draft === '' ? 0 : fromAmountInput(draft, deal.currency);

          if (amount !== saved) onSave(payment.type, amount);
        }}
      />
      {payment.scoreCampaignId && <PointsLimit deal={deal} campaignId={payment.scoreCampaignId} />}
    </div>
  );
};

/**
 * The deal's payments, one box per payment type of its pipeline. A type that pays with points
 * shows how much it may pay; the API refuses more than the campaign's rules allow.
 */
export const DealPayments = ({ deal, disabled }: { deal: DealDetail; disabled: boolean }) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const pipeline = useQuery(orpc.pipelines.get.queryOptions({ input: { id: deal.pipelineId } }));

  const update = useMutation(
    orpc.deals.update.mutationOptions(
      useMutationHandlers([
        orpc.deals.key(),
        orpc.stages.key(),
        orpc.loyaltyAccounts.key(),
        orpc.scoreCampaigns.key(),
      ]),
    ),
  );

  const types = pipeline.data?.paymentTypes ?? [];

  if (!types.length) return null;

  const paid = Object.values(deal.payments).reduce((sum, amount) => sum + amount, 0);

  return (
    <PanelSection title={t('payments', 'Payments')}>
      <div className="flex flex-col gap-2">
        {types.map((payment) => (
          <PaymentRow
            key={`${payment.type}-${String(deal.payments[payment.type] ?? 0)}`}
            deal={deal}
            payment={payment}
            disabled={disabled || update.isPending}
            onSave={(type, amount) =>
              update.mutate({ id: deal.id, payments: { ...deal.payments, [type]: amount } })
            }
          />
        ))}
        <span className="text-xs text-muted-foreground">
          {t('paid-of-total', 'Paid {{paid}} of {{total}}', {
            paid: money(paid, deal.currency),
            total: money(deal.totalAmount, deal.currency),
          })}
        </span>
      </div>
    </PanelSection>
  );
};
