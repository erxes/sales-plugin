import { useQuery } from '@tanstack/react-query';
import { type Control, type FieldPathByValue, type FieldValues, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Picker } from '~/components/Picker.tsx';
import { SettingField } from '~/components/SettingsFields.tsx';
import { paths } from '~/layout/paths.ts';
import { useMe } from '~/lib/me.ts';
import type { LoyaltyWallet } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

// Loyalty wallets are core's: Settings › Loyalty sets them up, and each lists the plugins that
// use it. Sales' campaigns, rules, rewards and payment types pick from the ones that list Sales.
// Core moves the tiers of a wallet with a tier measure, so sales sets only the others' tiers.

/** Who the API lets read the wallets (`loyaltyWallets.list`): the members who pick one. */
const PICKERS = [
  'loyalty.view',
  'loyalty_campaign.manage',
  'loyalty_assignment.manage',
  'voucher.manage',
  'coupon.manage',
  'pipeline.manage',
  'pos.manage',
] as const;

/** The member may read the wallets; the API refuses the others. */
export const useReadsWallets = () => {
  const me = useMe();

  return PICKERS.some((action) => me.sees(action));
};

/** Core's wallets that list Sales, archived ones marked; few, so one query serves every form. */
export const useWallets = () =>
  useQuery({ ...orpc.loyaltyWallets.list.queryOptions(), enabled: useReadsWallets() });

/** The wallet's tiers members can still pick, lowest first. */
const liveTiers = (wallet: Pick<LoyaltyWallet, 'tiers'> | undefined) =>
  (wallet?.tiers ?? []).filter((tier) => !tier.deprecated).toSorted((a, b) => a.order - b.order);

/** The live tiers of the wallet `walletId` names: a form's tier columns and bands. */
export const useWalletTiers = (walletId: string | null | undefined) =>
  liveTiers(useWallets().data?.find((wallet) => wallet.id === walletId));

/** A wallet whose tiers sales may set: it has tiers, and no tier measure moves them in core. */
export const setsTiers = (wallet: LoyaltyWallet) =>
  !wallet.tierMeasure && liveTiers(wallet).length > 0;

/**
 * The live wallets `fits` keeps, as picker options. `none` once core has answered with none to
 * offer, so the form can say where to add one (`NoWalletHint`).
 */
export const useWalletOptions = (fits: (wallet: LoyaltyWallet) => boolean = () => true) => {
  const wallets = useWallets();

  const options = (wallets.data ?? [])
    .filter((wallet) => !wallet.archived && fits(wallet))
    .map((wallet) => ({ value: wallet.id, label: wallet.name }));

  return {
    options,
    loading: wallets.isLoading,
    loaded: wallets.isSuccess,
    none: wallets.isSuccess && !options.length,
  };
};

const linkClass = 'text-primary-text underline-offset-4 hover:underline';

/**
 * What to do when a picker has no wallet to offer: add one in core's Settings › Loyalty, with
 * Sales in its plugins; `tiers` asks for tiers that no measure moves. Inline, for a field's hint.
 */
export const NoWalletHint = ({ tiers = false }: { tiers?: boolean }) => {
  const { t } = useTranslation('sales');

  return (
    <>
      {tiers
        ? t('no-tier-wallet-to-pick', 'No wallet with tiers that members and plugins set.')
        : t('no-wallet-to-pick', 'No wallet to pick.')}{' '}
      <Link to={paths.coreLoyalty} className={linkClass}>
        {tiers
          ? t(
              'add-tier-wallet-in-core',
              'In Settings › Loyalty, give a wallet tiers, set its tier measure to none and include Sales in its plugins.',
            )
          : t(
              'add-wallet-in-core',
              'Add one in Settings › Loyalty and include Sales in its plugins.',
            )}
      </Link>
    </>
  );
};

/** Where core keeps the wallets, for a page that names them. */
export const WalletsLink = () => {
  const { t } = useTranslation('sales');

  return (
    <Link to={paths.coreLoyalty} className={linkClass}>
      {t('manage-loyalty', 'Manage in Settings › Loyalty')}
    </Link>
  );
};

/**
 * A form's wallet, one of the live wallets `fits` keeps (`tiers`: those whose tiers sales sets).
 * With none to offer it says where to add one; a wallet the form holds that is no longer offered
 * says to pick another. `onPicked` runs after a pick, to clear what the old wallet decided.
 */
export const WalletSetting = <T extends FieldValues>({
  control,
  name,
  label,
  description,
  tiers = false,
  fits = tiers ? setsTiers : undefined,
  onPicked,
}: {
  control: Control<T>;
  name: FieldPathByValue<T, string | null>;
  label: string;
  description?: string;
  tiers?: boolean;
  fits?: (wallet: LoyaltyWallet) => boolean;
  onPicked?: (walletId: string | null) => void;
}) => {
  const { t } = useTranslation('sales');
  const { options, loading, loaded, none } = useWalletOptions(fits);
  const value = useWatch({ control, name });
  const picked = typeof value === 'string' && value ? value : null;
  const gone = loaded && picked !== null && !options.some((option) => option.value === picked);

  const hint = none ? (
    <NoWalletHint tiers={tiers} />
  ) : gone ? (
    t('wallet-not-offered', 'Its wallet is archived or no longer offered here: pick another.')
  ) : (
    description
  );

  return (
    <SettingField control={control} name={name} label={label} description={hint}>
      {(field) => (
        <Picker
          variant="outline"
          className="w-full"
          label={label}
          placeholder={t('pick-wallet', 'Pick a wallet')}
          loading={loading}
          disabled={none}
          options={options}
          value={typeof field.value === 'string' ? field.value : null}
          onChange={(next) => {
            field.onChange(next);
            onPicked?.(next);
          }}
        />
      )}
    </SettingField>
  );
};
