import type { PluginManifest } from '@erxes/core-contract';

/**
 * What core's customer filter reads from sales (the manifest's `relations`): each customer's
 * deals and POS orders, from the views of `drizzle/0011_customer_relations.sql`. Core counts
 * them and measures the fields each names: "Deals: count ≥ 2 where Status is Won", "POS orders:
 * latest Ordered more than 60 days ago". Choices are the views' labels; money is in the
 * smallest unit; `products` holds core product ids, which the filter picks by name.
 */

const PRODUCTS = { key: 'products', label: 'Product', type: 'product', array: true } as const;

export const RELATIONS = [
  {
    key: 'deals',
    contentType: 'customer',
    label: 'Deals',
    view: 'sales_customer_deals',
    permission: 'sales.deal.view',
    fields: [
      { key: 'amount', label: 'Amount', type: 'number', money: true, measures: ['sum', 'max'] },
      { key: 'status', label: 'Status', type: 'select', options: ['Open', 'Won', 'Lost'] },
      { key: 'pipeline', label: 'Pipeline', type: 'text' },
      { key: 'stage', label: 'Stage', type: 'text' },
      {
        key: 'priority',
        label: 'Priority',
        type: 'select',
        options: ['Critical', 'High', 'Normal', 'Low'],
      },
      { key: 'assigned', label: 'Assigned to', type: 'member', array: true },
      PRODUCTS,
      { key: 'created_at', label: 'Created', type: 'date', measures: ['min', 'max'] },
      { key: 'closes_at', label: 'Close date', type: 'date', measures: ['max'] },
    ],
  },
  {
    key: 'pos_orders',
    contentType: 'customer',
    label: 'POS orders',
    view: 'sales_customer_pos_orders',
    permission: 'sales.pos_order.view',
    fields: [
      {
        key: 'total',
        label: 'Total',
        type: 'number',
        money: true,
        measures: ['sum', 'avg', 'max'],
      },
      {
        key: 'status',
        label: 'Status',
        type: 'select',
        options: ['New', 'Doing', 'Redoing', 'Done', 'Complete', 'Pending', 'Returned'],
      },
      {
        key: 'type',
        label: 'Type',
        type: 'select',
        options: ['Take away', 'Eat in', 'Saved', 'Delivery', 'Spend', 'Loss', 'Reject'],
      },
      { key: 'pos', label: 'POS', type: 'text' },
      { key: 'paid', label: 'Paid', type: 'boolean' },
      PRODUCTS,
      { key: 'ordered_at', label: 'Ordered', type: 'date', measures: ['min', 'max'] },
    ],
  },
] satisfies NonNullable<PluginManifest['relations']>;
