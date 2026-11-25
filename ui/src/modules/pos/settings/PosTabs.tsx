import {
  IconAdjustmentsHorizontal,
  IconArmchair,
  IconAward,
  IconBriefcase,
  IconCashRegister,
  IconCategory,
  IconCreditCard,
  IconDeviceDesktop,
  IconDiscount,
  IconKey,
  IconListCheck,
  IconWallet,
} from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { PaymentsCard } from '~/components/PaymentsCard.tsx';
import { PaymentTypesEditor } from '~/components/PaymentTypesEditor.tsx';
import type { SettingsTab } from '~/components/SettingsTabs.tsx';
import { useMe } from '~/lib/me.ts';
import type { PosDetail } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { ClientToken } from './ClientToken.tsx';
import { PosDealFields } from './PosDealFields.tsx';
import { GeneralFields, RuleFields, TillFields } from './PosFields.tsx';
import { PosLoyaltyFields } from './PosLoyaltyFields.tsx';
import { PosPricing } from './PosPricing.tsx';
import { PosScreenFields } from './PosScreenFields.tsx';
import { PosTeamFields } from './PosTeamFields.tsx';
import type { PosValues } from './posDraft.ts';
import { ProductGroupsEditor } from './ProductGroupsEditor.tsx';
import { SlotsEditor } from './SlotsEditor.tsx';
import { TillPasswords } from './TillPasswords.tsx';

type PosTab =
  | 'general'
  | 'till'
  | 'payments'
  | 'loyalty'
  | 'deals'
  | 'rules'
  | 'screens'
  | 'menu'
  | 'tables';

/**
 * The tab each field of the POS's form is on. The fields no card shows, kept as the old POS
 * set them, go with the tab nearest what they are for.
 */
export const POS_FIELD_TABS: Record<keyof PosValues, PosTab> = {
  id: 'general',
  name: 'general',
  description: 'general',
  isOnline: 'general',
  pdomain: 'general',
  adminIds: 'general',
  cashierIds: 'general',
  branchId: 'general',
  departmentId: 'general',
  allowBranchIds: 'general',
  customerCreateConfig: 'general',
  deliveryConfig: 'deals',
  cardsConfig: 'deals',
  beginNumber: 'till',
  maxSkipNumber: 'till',
  allowTypes: 'till',
  orderPassword: 'till',
  serviceChargePercent: 'till',
  serviceChargeProductId: 'till',
  initialCategoryIds: 'till',
  paymentTypes: 'payments',
  earnCampaignId: 'loyalty',
  earnTier: 'loyalty',
  showRemainder: 'rules',
  checkRemainder: 'rules',
  checkExcludeCategoryIds: 'rules',
  saveRemainder: 'rules',
  banFractions: 'rules',
  issueEbarimt: 'rules',
  acceptCoupons: 'rules',
  acceptVouchers: 'rules',
  kitchenScreen: 'screens',
  waitingScreen: 'screens',
  permissionConfig: 'screens',
  uiOptions: 'screens',
  kioskMachine: 'screens',
  kioskExcludeCategoryIds: 'screens',
  kioskExcludeProductIds: 'screens',
  productGroups: 'menu',
  productDetails: 'menu',
  categoryProducts: 'menu',
  slots: 'tables',
};

/**
 * What acts at once on a POS: how it is paid (core's gateways and eBarimt config), the plans
 * pricing at it, and how its app and staff sign in.
 */
const useActionTabs = (pos: PosDetail) => {
  const { t } = useTranslation('sales');
  const me = useMe();

  const queryClient = useQueryClient();

  const payments: SettingsTab<'accounts'> = {
    value: 'accounts',
    label: t('payments-card', 'Payments'),
    icon: IconWallet,
    content: (
      <PaymentsCard
        saved={{ gatewayIds: pos.paymentGatewayIds, ebarimtId: pos.ebarimtId }}
        scope={`sales-payments:pos:${pos.id}`}
        canChange={me.can('pos.manage')}
        save={(choice) => client.pos.setPayments({ id: pos.id, ...choice })}
        onSaved={() => queryClient.invalidateQueries({ queryKey: orpc.pos.key() })}
      />
    ),
  };

  const pricing: SettingsTab<'pricing'> = {
    value: 'pricing',
    label: t('pos-pricing', 'Pricing plans'),
    icon: IconDiscount,
    content: <PosPricing pos={pos} />,
  };

  const signIn: SettingsTab<'sign-in'> = {
    value: 'sign-in',
    label: t('pos-sign-in', 'Sign-in'),
    icon: IconKey,
    content: (
      <>
        <ClientToken posId={pos.id} />
        <TillPasswords userIds={[...new Set([...pos.adminIds, ...pos.cashierIds])]} />
      </>
    ),
  };

  return [
    payments,
    ...(me.sees('pricing.view') ? [pricing] : []),
    ...(me.can('pos.manage') ? [signIn] : []),
  ];
};

/** The POS page's tabs, in the order a till is set up, then what acts at once. */
export const usePosTabs = (pos: PosDetail) => {
  const { t } = useTranslation('sales');

  const tabs: [SettingsTab<PosTab>, ...SettingsTab<PosTab>[]] = [
    {
      value: 'general',
      label: t('general', 'General'),
      icon: IconAdjustmentsHorizontal,
      content: (
        <>
          <GeneralFields />
          <PosTeamFields />
        </>
      ),
    },
    {
      value: 'till',
      label: t('pos-till', 'Till'),
      icon: IconCashRegister,
      content: <TillFields />,
    },
    {
      value: 'payments',
      label: t('payment-types', 'Payment types'),
      icon: IconCreditCard,
      content: (
        <PaymentTypesEditor
          walletOwners={['customer', 'company', 'user']}
          description={t(
            'pos-payments-hint',
            'Cash and the card terminal are always offered. Add other ways to pay, such as a bank app or a voucher.',
          )}
        />
      ),
    },
    {
      value: 'loyalty',
      label: t('loyalty', 'Loyalty'),
      icon: IconAward,
      content: <PosLoyaltyFields />,
    },
    {
      value: 'deals',
      label: t('deals', 'Deals'),
      icon: IconBriefcase,
      content: <PosDealFields />,
    },
    {
      value: 'rules',
      label: t('pos-rules', 'Selling rules'),
      icon: IconListCheck,
      content: <RuleFields />,
    },
    {
      value: 'screens',
      label: t('pos-screens', 'Screens'),
      icon: IconDeviceDesktop,
      content: <PosScreenFields />,
    },
    {
      value: 'menu',
      label: t('menu', 'Menu'),
      icon: IconCategory,
      content: <ProductGroupsEditor />,
    },
    { value: 'tables', label: t('tables', 'Tables'), icon: IconArmchair, content: <SlotsEditor /> },
  ];

  return { tabs, actions: useActionTabs(pos) };
};
