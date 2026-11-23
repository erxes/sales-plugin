import { IconAlertTriangle, IconGiftCard, IconPlus, IconX } from '@tabler/icons-react';
import type { Client } from '@sales/api';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Badge, Button, IconTip } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Picker } from '~/components/Picker.tsx';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { DealDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { useVoucherEnd, useVoucherGives } from './gives.ts';

type DealVouchers = Awaited<ReturnType<Client['vouchers']['ofDeal']>>;

type Picked = NonNullable<DealVouchers['picked']>;

type OnDeal = DealVouchers['bonus'][number];

type Choice = DealVouchers['choices'][number];

/** `vouchers.setOnDeal`, refetching the deal's vouchers, its lines and its board. */
const useSetVoucher = () =>
  useMutation(
    orpc.vouchers.setOnDeal.mutationOptions(
      useMutationHandlers([orpc.vouchers.key(), orpc.deals.key(), orpc.stages.key()]),
    ),
  );

/** "until 12 Dec 2026"; nothing for a voucher that never ends. */
const useUntil = () => {
  const { t } = useTranslation('sales');
  const endOf = useVoucherEnd();

  return (voucher: Pick<OnDeal, 'expiresAt' | 'state'>) =>
    voucher.expiresAt ? t('voucher-until', 'until {{day}}', { day: endOf(voucher).day }) : '';
};

/** Why the deal can't be won with the picked voucher as it stands, beside it. */
const Warning = ({ why }: { why: string }) => (
  <IconTip label={why}>
    <span className="flex shrink-0 text-warning-text">
      <IconAlertTriangle aria-hidden="true" className="size-3.5" />
      <span className="sr-only">{why}</span>
    </span>
  </IconTip>
);

/**
 * The picked voucher: its title, what it takes off and until when, with a warning while it takes
 * nothing off the deal; ✕ takes it off.
 */
const PickedVoucher = ({
  deal,
  voucher,
  disabled,
}: {
  deal: DealDetail;
  voucher: Picked;
  disabled: boolean;
}) => {
  const { t } = useTranslation('sales');
  const gives = useVoucherGives([voucher]);
  const until = useUntil();
  const set = useSetVoucher();

  return (
    <span className="flex items-center gap-1.5 text-xs">
      <IconGiftCard className="size-4 text-muted-foreground" aria-hidden="true" />
      <span className="font-medium">{voucher.campaignTitle}</span>
      <span className="text-muted-foreground tabular-nums">{gives(voucher)}</span>
      <span className="text-muted-foreground">{until(voucher)}</span>
      {voucher.reason && <Warning why={voucher.reason} />}
      {voucher.redeemed ? (
        <Badge variant="secondary">{t('voucher-used-when-won', 'Used')}</Badge>
      ) : (
        !disabled && (
          <Button
            variant="ghost"
            size="icon"
            className="size-6"
            disabled={set.isPending}
            aria-label={t('voucher-take-off', 'Take the voucher off')}
            onClick={() => set.mutate({ dealId: deal.id, voucherId: null })}
          >
            <IconX />
          </Button>
        )
      )}
    </span>
  );
};

/** "+ Voucher": the customer's and company's vouchers, those the deal can't take locked with why. */
const VoucherChoices = ({ deal, choices }: { deal: DealDetail; choices: Choice[] }) => {
  const { t } = useTranslation('sales');
  const gives = useVoucherGives(choices);
  const until = useUntil();
  const set = useSetVoucher();

  return (
    <Picker
      variant="relation"
      label={t('voucher-pick', 'Pick a voucher')}
      value={null}
      disabled={set.isPending}
      display={
        <>
          <IconPlus />
          {t('voucher', 'Voucher')}
        </>
      }
      options={choices.map((choice) => ({
        value: choice.id,
        label: [choice.campaignTitle, gives(choice), until(choice)].filter(Boolean).join(' '),
        icon: <IconGiftCard className="text-muted-foreground" />,
        locked: choice.reason ?? undefined,
      }))}
      onChange={(voucherId) => {
        if (voucherId) set.mutate({ dealId: deal.id, voucherId });
      }}
    />
  );
};

/** The free units each bonus voucher gives the deal by itself. */
const BonusVouchers = ({ vouchers }: { vouchers: OnDeal[] }) => {
  const { t } = useTranslation('sales');
  const gives = useVoucherGives(vouchers);

  return vouchers.map((voucher) => (
    <span key={voucher.id} className="flex items-center gap-1.5 text-xs">
      <IconGiftCard className="size-4 text-muted-foreground" aria-hidden="true" />
      <span className="font-medium">{voucher.campaignTitle}</span>
      <span className="text-muted-foreground">
        {gives({ ...voucher, bonusCount: voucher.units })}
      </span>
      {voucher.redeemed && <Badge variant="secondary">{t('voucher-used-when-won', 'Used')}</Badge>}
    </span>
  ));
};

/**
 * The deal's vouchers in its totals bar, beside its coupon: the discount voucher picked for it,
 * or "+ Voucher" while the deal is open and its customer or company has vouchers, those it can't
 * take locked with why; then the free units their bonus vouchers give by themselves. Once the
 * deal is won they are used and stay.
 */
export const DealVoucher = ({ deal, disabled }: { deal: DealDetail; disabled: boolean }) => {
  const vouchers = useQuery(orpc.vouchers.ofDeal.queryOptions({ input: { dealId: deal.id } }));
  const { data } = vouchers;

  if (!data) return null;

  const picking = !data.picked && !disabled && data.open && data.choices.length > 0;

  return (
    <>
      {data.picked && <PickedVoucher deal={deal} voucher={data.picked} disabled={disabled} />}
      {picking && <VoucherChoices deal={deal} choices={data.choices} />}
      {data.bonus.length > 0 && <BonusVouchers vouchers={data.bonus} />}
    </>
  );
};
