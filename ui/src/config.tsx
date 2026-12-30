import {
  IconAward,
  IconBriefcase2,
  IconCashRegister,
  IconChecklist,
  IconGiftCard,
  IconPackage,
  IconReceipt,
  IconReceiptTax,
  IconTruckDelivery,
} from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { lazy } from 'react';
import { getI18n } from 'react-i18next';
import {
  CHECKLISTS_TAB,
  DEAL_TIMELINE,
  DEAL_TYPE,
  dealContacts,
  dealPath,
} from '@/deals/record/dealRecord.ts';
import {
  coverPath,
  orderContacts,
  orderPath,
  POS_COVER_TIMELINE,
  POS_COVER_TYPE,
  POS_ORDER_TIMELINE,
  POS_ORDER_TYPE,
} from '@/pos/record/posRecords.ts';
import { VOUCHER_TYPE, voucherPath } from '@/loyalty/vouchers/record/voucherRecord.ts';
import { client, orpc, PLUGIN } from './orpc.ts';

// The config's words, which core shows in the member's language: the English is the key.
getI18n().addResourceBundle(
  'mn',
  PLUGIN,
  {
    Sales: 'Борлуулалт',
    Deal: 'Хэлцэл',
    Deals: 'Хэлцэл',
    Products: 'Бүтээгдэхүүн',
    'Products & services': 'Бараа, үйлчилгээ',
    Checklists: 'Шалгах жагсаалт',
    'POS order': 'POS захиалга',
    'POS orders': 'POS захиалга',
    'POS cover': 'Хаалт',
    eBarimt: 'eBarimt',
    Voucher: 'Ваучер',
    Vouchers: 'Ваучер',
    Loyalty: 'Лоялти',
    Delivery: 'Хүргэлт',
  },
  true,
  true,
);

// Each loads when a record or tab first shows it: web loads `./config` for every page.
// The Mongolian text comes with the first of them, so `./config` stays small.
const withText =
  <T,>(load: () => Promise<T>) =>
  async () => {
    const [module, text] = await Promise.all([load(), import('~/i18n/i18n.ts')]);

    text.registerTranslations();

    return module;
  };

const dealPanel = withText(() => import('@/deals/record/DealPanel.tsx'));
const dealSummary = withText(() => import('@/deals/record/DealSummary.tsx'));
const dealDetail = withText(() => import('@/deals/record/DealDetail.tsx'));
const dealTabs = withText(() => import('@/deals/record/DealTabs.tsx'));
const dealNew = withText(() => import('@/deals/record/DealNew.tsx'));
const orderPanel = withText(() => import('@/pos/record/OrderPanel.tsx'));
const coverPanel = withText(() => import('@/pos/record/CoverPanel.tsx'));
const deliveryTab = withText(() => import('@/papa/DeliveryTab.tsx'));
const relationTabs = withText(() => import('@/contacts/RelationTabs.tsx'));
const vouchersTab = withText(() => import('@/loyalty/vouchers/VouchersTab.tsx'));
const voucherPanel = withText(() => import('@/loyalty/vouchers/record/VoucherPanel.tsx'));
const voucherNew = withText(() => import('@/loyalty/vouchers/record/VoucherNew.tsx'));
const dealLoyaltyTab = withText(() => import('@/loyalty/scores/DealLoyaltyTab.tsx'));

const DealTitle = lazy(async () => ({ default: (await dealPanel()).DealTitle }));
const DealSubtitle = lazy(async () => ({ default: (await dealPanel()).DealSubtitle }));
const DealSummary = lazy(async () => ({ default: (await dealSummary()).DealSummary }));
const DealActions = lazy(async () => ({ default: (await dealPanel()).DealActions }));
const DealDetail = lazy(async () => ({ default: (await dealDetail()).DealDetail }));
const DealNew = lazy(async () => ({ default: (await dealNew()).DealNew }));
const DealProductsTab = lazy(async () => ({ default: (await dealTabs()).DealProductsTab }));
const DealChecklistsTab = lazy(async () => ({ default: (await dealTabs()).DealChecklistsTab }));
const DealReceiptsTab = lazy(async () => ({ default: (await dealTabs()).DealReceiptsTab }));
const DealOrdersTab = lazy(async () => ({ default: (await dealTabs()).DealOrdersTab }));
const OrderTitle = lazy(async () => ({ default: (await orderPanel()).OrderTitle }));
const OrderSubtitle = lazy(async () => ({ default: (await orderPanel()).OrderSubtitle }));
const OrderSummary = lazy(async () => ({ default: (await orderPanel()).OrderSummary }));
const OrderDetail = lazy(async () => ({ default: (await orderPanel()).OrderDetail }));
const OrderDeliveryTab = lazy(async () => ({ default: (await deliveryTab()).OrderDeliveryTab }));
const CoverTitle = lazy(async () => ({ default: (await coverPanel()).CoverTitle }));
const CoverSubtitle = lazy(async () => ({ default: (await coverPanel()).CoverSubtitle }));
const CoverSummary = lazy(async () => ({ default: (await coverPanel()).CoverSummary }));
const CoverActions = lazy(async () => ({ default: (await coverPanel()).CoverActions }));
const CoverDetail = lazy(async () => ({ default: (await coverPanel()).CoverDetail }));
const DealsTab = lazy(async () => ({ default: (await relationTabs()).DealsTab }));
const PosOrdersTab = lazy(async () => ({ default: (await relationTabs()).PosOrdersTab }));
const VoucherTitle = lazy(async () => ({ default: (await voucherPanel()).VoucherTitle }));
const VoucherSubtitle = lazy(async () => ({ default: (await voucherPanel()).VoucherSubtitle }));
const VoucherSummary = lazy(async () => ({ default: (await voucherPanel()).VoucherSummary }));
const VoucherActions = lazy(async () => ({ default: (await voucherPanel()).VoucherActions }));
const VoucherDetail = lazy(async () => ({ default: (await voucherPanel()).VoucherDetail }));
const VoucherNew = lazy(async () => ({ default: (await voucherNew()).VoucherNew }));
const VouchersTab = lazy(async () => ({ default: (await vouchersTab()).VouchersTab }));
const DealLoyaltyTab = lazy(async () => ({ default: (await dealLoyaltyTab()).DealLoyaltyTab }));

/** Core's customers and companies, as relation tabs name the records they show on. */
const CONTACT_TYPES = ['core:customer', 'core:company'];

/**
 * What web reads from `./config`: the app tab, the page module under `/sales/*`, the records
 * core's side panel opens (deals, POS orders and covers) and the tabs sales adds to other
 * records (their deals and POS orders).
 */
export const CONFIG: IUIConfig = {
  name: PLUGIN,
  path: PLUGIN,
  icon: IconBriefcase2,
  modules: [{ name: PLUGIN, path: PLUGIN, icon: IconBriefcase2 }],
  recordTypes: [
    {
      contentType: DEAL_TYPE,
      title: 'Deal',
      icon: IconBriefcase2,
      detailPath: dealPath,
      Title: DealTitle,
      Subtitle: DealSubtitle,
      Summary: DealSummary,
      Actions: DealActions,
      Detail: DealDetail,
      New: DealNew,
      tabs: [
        {
          value: 'products',
          label: 'Products & services',
          icon: IconPackage,
          component: DealProductsTab,
        },
        {
          value: CHECKLISTS_TAB,
          label: 'Checklists',
          icon: IconChecklist,
          component: DealChecklistsTab,
        },
        { value: 'orders', label: 'POS orders', icon: IconReceipt, component: DealOrdersTab },
        { value: 'ebarimt', label: 'eBarimt', icon: IconReceiptTax, component: DealReceiptsTab },
        { value: 'loyalty', label: 'Loyalty', icon: IconAward, component: DealLoyaltyTab },
      ],
      contacts: dealContacts,
      activity: DEAL_TIMELINE,
      // Data Extensions fields: core keeps them (their settings page and the Fields tab), the
      // deal keeps the values by field id, where accounting and Erkhet write their answers too.
      dataFields: {
        type: `${PLUGIN}.deal`,
        values: (id) => orpc.deals.properties.queryOptions({ input: { id } }),
        save: (id, patch) => client.deals.saveProperties({ id, patch }),
      },
    },
    {
      contentType: POS_ORDER_TYPE,
      title: 'POS order',
      icon: IconReceipt,
      detailPath: orderPath,
      Title: OrderTitle,
      Subtitle: OrderSubtitle,
      Summary: OrderSummary,
      Detail: OrderDetail,
      tabs: [
        {
          value: 'delivery',
          label: 'Delivery',
          icon: IconTruckDelivery,
          component: OrderDeliveryTab,
        },
      ],
      contacts: orderContacts,
      activity: POS_ORDER_TIMELINE,
    },
    {
      contentType: POS_COVER_TYPE,
      title: 'POS cover',
      icon: IconCashRegister,
      detailPath: coverPath,
      Title: CoverTitle,
      Subtitle: CoverSubtitle,
      Summary: CoverSummary,
      Actions: CoverActions,
      Detail: CoverDetail,
      activity: POS_COVER_TIMELINE,
    },
    // Its history is its own: the Detail tab shows every step.
    {
      contentType: VOUCHER_TYPE,
      title: 'Voucher',
      icon: IconGiftCard,
      detailPath: voucherPath,
      Title: VoucherTitle,
      Subtitle: VoucherSubtitle,
      Summary: VoucherSummary,
      Actions: VoucherActions,
      Detail: VoucherDetail,
      New: VoucherNew,
    },
  ],
  relationTabs: [
    // A customer's or company's deals and POS orders: both are bought by either.
    {
      name: 'deals',
      title: 'Deals',
      icon: IconBriefcase2,
      hosts: CONTACT_TYPES,
      component: DealsTab,
    },
    {
      name: 'pos-orders',
      title: 'POS orders',
      icon: IconReceipt,
      hosts: CONTACT_TYPES,
      component: PosOrdersTab,
    },
    // A customer's or company's vouchers. Their points are core's own Loyalty tab.
    {
      name: 'vouchers',
      title: 'Vouchers',
      icon: IconGiftCard,
      hosts: CONTACT_TYPES,
      component: VouchersTab,
    },
  ],
};
