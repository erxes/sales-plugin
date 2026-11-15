import { IconBriefcase2, IconShoppingCart } from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { lazy } from 'react';
import { PLUGIN } from './orpc.ts';

// Loaded when a customer's or company's panel first shows them, not with the config.
const ContactDeals = lazy(() =>
  import('@/contacts/ContactSections.tsx').then((module) => ({ default: module.ContactDeals })),
);

const ContactOrders = lazy(() =>
  import('@/contacts/ContactSections.tsx').then((module) => ({ default: module.ContactOrders })),
);

/**
 * What web reads from `./config`: the app tab, the page module under `/sales/*`, and the
 * sections on core's customer and company panel (their deals and POS orders).
 */
export const CONFIG: IUIConfig = {
  name: PLUGIN,
  path: PLUGIN,
  icon: IconBriefcase2,
  modules: [{ name: PLUGIN, path: PLUGIN, icon: IconBriefcase2 }],
  recordSections: [
    { contentType: 'core:customer', title: 'Deals', icon: IconBriefcase2, component: ContactDeals },
    { contentType: 'core:company', title: 'Deals', icon: IconBriefcase2, component: ContactDeals },
    {
      contentType: 'core:customer',
      title: 'POS orders',
      icon: IconShoppingCart,
      component: ContactOrders,
    },
    {
      contentType: 'core:company',
      title: 'POS orders',
      icon: IconShoppingCart,
      component: ContactOrders,
    },
  ],
};
