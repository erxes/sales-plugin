import type { PluginManifest } from '@erxes/core-contract';

// What the eCommerce stock adds to the manifest (`core.ts` spreads it in): a POS with a branch
// sells from the eCommerce store's stock there (`modules/ecommerce`, `modules/pos/client/storeStock.ts`).

export const ECOMMERCE = 'ecommerce';

/** `<api>/jobs/store_stock.move`: a paid or returned POS order moves the store's stock at its branch. */
export const STORE_STOCK_JOB = 'store_stock.move';

/** Reading and moving the store's stock, which the owner approves in core. */
export const ECOMMERCE_READS = [
  {
    plugin: ECOMMERCE,
    permissions: ['ecommerce.products.view', 'ecommerce.stock.manage'],
    reason:
      'The shop till sells from the online store’s stock at its branch, and returns put the stock back.',
  },
] satisfies PluginManifest['pluginReads'];
