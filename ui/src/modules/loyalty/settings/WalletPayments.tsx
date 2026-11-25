import { IconWallet } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Label, Switch, useFormat, useMoney } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  PaymentRulesPicker,
  type PaymentRow,
  WALLET_RULES,
} from '~/components/PaymentRulesPicker.tsx';
import { MultiPicker } from '~/components/Picker.tsx';
import { paths } from '~/layout/paths.ts';
import { useMe } from '~/lib/me.ts';
import { useOrgCurrency } from '~/lib/people.ts';
import type { LoyaltyWallet } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

/**
 * A wallet's spending rules in one line: what a point pays (once the organisation's currency is
 * known), the share, the least balance, the step.
 */
const useSpendLine = () => {
  const { t } = useTranslation('sales');
  const { number } = useFormat();
  const money = useMoney();
  const currency = useOrgCurrency();

  return (wallet: LoyaltyWallet) => {
    const { maxShare, minBalance, step } = wallet.spendRules;

    return [
      currency
        ? t('point-pays', 'A point pays {{value}}', { value: money(wallet.pointValue, currency) })
        : null,
      maxShare === null
        ? t('any-share', 'any part of a sale')
        : t('up-to-share', 'up to {{share}}% of a sale', { share: number(maxShare) }),
      minBalance
        ? t('from-balance', 'once the balance reaches {{points}}', { points: number(minBalance) })
        : null,
      step ? t('in-steps', 'in steps of {{points}} points', { points: number(step) }) : null,
    ]
      .filter((part) => part !== null)
      .join(' · ');
  };
};

/** One wallet sales may pay from: its name, its spending rules, its payment rules, and where to change them. */
const WalletLine = ({
  wallet,
  row,
  index,
}: {
  wallet: LoyaltyWallet | undefined;
  row: PaymentRow;
  /** The row's place in the form's `paymentTypes`. */
  index: number;
}) => {
  const { t } = useTranslation('sales');
  const spendLine = useSpendLine();

  return (
    <div className="flex items-center gap-3 rounded-md border px-3 py-2">
      <IconWallet className="size-4 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{wallet?.name ?? row.title}</span>
        <span className="truncate text-xs text-muted-foreground">
          {wallet ? spendLine(wallet) : t('wallet-unavailable', 'This wallet is archived or gone')}
        </span>
      </div>
      <PaymentRulesPicker index={index} row={row} offered={WALLET_RULES} />
      {wallet && (
        <Link
          to={paths.settingsLoyaltyWallet(wallet.id)}
          className="shrink-0 text-xs text-primary hover:underline"
        >
          {t('spending-rules', 'Spending rules')}
        </Link>
      )}
    </div>
  );
};

/** Turning paying with points on and off, with what it means. */
const PayWithPointsSwitch = ({
  on,
  onChange,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    // Laid as `SwitchSetting` lays a setting: the label and hint left, the switch right.
    <div className="flex items-center gap-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Label variant="plain" htmlFor="pay-with-points">
          {t('pay-with-points', 'Pay with points')}
        </Label>
        <p className="text-xs text-accent-foreground">
          {t(
            'pay-with-points-hint',
            'Customers pay part of a sale from a loyalty wallet, by the wallet’s spending rules.',
          )}
        </p>
      </div>
      <Switch id="pay-with-points" checked={on} onCheckedChange={onChange} />
    </div>
  );
};

/**
 * Paying with points: the wallets a pipeline's deals or a POS's orders may pay from. Each is a
 * payment row keyed by its wallet; the wallet's own spending rules say how much it pays.
 */
export const WalletPayments = ({
  rows,
  ownerTypes,
  onChange,
}: {
  /** The form's payment types; the wallets' rows are those with a `walletId`. */
  rows: PaymentRow[];
  /** The owners these sales have: a deal pays with its customer's points. */
  ownerTypes: LoyaltyWallet['ownerType'][];
  /** Sets the wallets' rows. */
  onChange: (walletRows: PaymentRow[]) => void;
}) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const visible = me.sees('loyalty.view') || me.sees('loyalty_wallet.manage');

  const wallets = useQuery({
    ...orpc.loyaltyWallets.list.queryOptions({ input: {} }),
    enabled: visible,
  });

  // Turned on with no wallet picked yet still shows the picker.
  const [opened, setOpened] = useState(false);

  if (!visible) return null;

  const all = wallets.data ?? [];
  const walletRows = rows.flatMap((row, index) => (row.walletId ? [{ row, index }] : []));
  const on = opened || walletRows.length > 0;

  const offered = all.filter(
    (wallet) => !wallet.archivedAt && ownerTypes.includes(wallet.ownerType),
  );

  const pick = (ids: string[]) =>
    onChange(
      ids.map(
        (walletId) =>
          rows.find((row) => row.walletId === walletId) ?? {
            walletId,
            title: all.find((wallet) => wallet.id === walletId)?.name ?? '',
          },
      ),
    );

  return (
    <div className="flex flex-col gap-3 border-t pt-4">
      <PayWithPointsSwitch
        on={on}
        onChange={(next) => {
          setOpened(next);

          if (!next) onChange([]);
        }}
      />
      {on && (
        <MultiPicker
          variant="outline"
          className="w-full sm:w-96"
          label={t('wallets', 'Wallets')}
          placeholder={t('choose-wallets', 'Choose wallets')}
          loading={wallets.isLoading}
          options={offered.map((wallet) => ({ value: wallet.id, label: wallet.name }))}
          values={walletRows.flatMap(({ row }) => (row.walletId ? [row.walletId] : []))}
          onChange={pick}
        />
      )}
      {on &&
        walletRows.map(({ row, index }) => (
          <WalletLine
            key={row.walletId}
            row={row}
            index={index}
            wallet={all.find((wallet) => wallet.id === row.walletId && !wallet.archivedAt)}
          />
        ))}
    </div>
  );
};
