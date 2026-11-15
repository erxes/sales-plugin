import {
  IconBriefcase2,
  IconCashRegister,
  IconChecklist,
  IconPackage,
  IconReceipt,
  IconReceiptTax,
  IconShoppingCart,
} from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { lazy } from 'react';
import { DEAL_TIMELINE, DEAL_TYPE, dealContacts, dealPath } from '@/deals/record/dealRecord.ts';
import {
  coverPath,
  orderContacts,
  orderPath,
  POS_COVER_TIMELINE,
  POS_COVER_TYPE,
  POS_ORDER_TIMELINE,
  POS_ORDER_TYPE,
} from '@/pos/record/posRecords.ts';
import { PLUGIN } from './orpc.ts';

// Each loads when a record or tab first shows it: web loads `./config` for every page.
const dealPanel = () => import('@/deals/record/DealPanel.tsx');
const dealDetail = () => import('@/deals/record/DealDetail.tsx');
const dealTabs = () => import('@/deals/record/DealTabs.tsx');
const dealNew = () => import('@/deals/record/DealNew.tsx');
const orderPanel = () => import('@/pos/record/OrderPanel.tsx');
const coverPanel = () => import('@/pos/record/CoverPanel.tsx');
const relationTabs = () => import('@/contacts/RelationTabs.tsx');

const DealTitle = lazy(async () => ({ default: (await dealPanel()).DealTitle }));
const DealActions = lazy(async () => ({ default: (await dealPanel()).DealActions }));
const DealDetail = lazy(async () => ({ default: (await dealDetail()).DealDetail }));
const DealNew = lazy(async () => ({ default: (await dealNew()).DealNew }));
const DealProductsTab = lazy(async () => ({ default: (await dealTabs()).DealProductsTab }));
const DealChecklistsTab = lazy(async () => ({ default: (await dealTabs()).DealChecklistsTab }));
const DealReceiptsTab = lazy(async () => ({ default: (await dealTabs()).DealReceiptsTab }));
const DealOrdersTab = lazy(async () => ({ default: (await dealTabs()).DealOrdersTab }));
const OrderTitle = lazy(async () => ({ default: (await orderPanel()).OrderTitle }));
const OrderDetail = lazy(async () => ({ default: (await orderPanel()).OrderDetail }));
const OrderPaymentsTab = lazy(async () => ({ default: (await orderPanel()).OrderPaymentsTab }));
const CoverTitle = lazy(async () => ({ default: (await coverPanel()).CoverTitle }));
const CoverActions = lazy(async () => ({ default: (await coverPanel()).CoverActions }));
const CoverDetail = lazy(async () => ({ default: (await coverPanel()).CoverDetail }));
const DealsTab = lazy(async () => ({ default: (await relationTabs()).DealsTab }));
const PosOrdersTab = lazy(async () => ({ default: (await relationTabs()).PosOrdersTab }));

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
      Actions: DealActions,
      Detail: DealDetail,
      New: DealNew,
      tabs: [
        { value: 'products', label: 'Products', icon: IconPackage, component: DealProductsTab },
        {
          value: 'checklists',
          label: 'Checklists',
          icon: IconChecklist,
          component: DealChecklistsTab,
        },
        { value: 'orders', label: 'POS orders', icon: IconReceipt, component: DealOrdersTab },
        { value: 'ebarimt', label: 'eBarimt', icon: IconReceiptTax, component: DealReceiptsTab },
      ],
      contacts: dealContacts,
      activity: DEAL_TIMELINE,
    },
    {
      contentType: POS_ORDER_TYPE,
      title: 'POS order',
      icon: IconReceipt,
      detailPath: orderPath,
      Title: OrderTitle,
      Detail: OrderDetail,
      tabs: [
        {
          value: 'payments',
          label: 'Payments',
          icon: IconShoppingCart,
          component: OrderPaymentsTab,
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
      Actions: CoverActions,
      Detail: CoverDetail,
      activity: POS_COVER_TIMELINE,
    },
  ],
  relationTabs: [
    { name: 'deals', title: 'Deals', icon: IconBriefcase2, component: DealsTab },
    { name: 'pos-orders', title: 'POS orders', icon: IconReceipt, component: PosOrdersTab },
  ],
};
