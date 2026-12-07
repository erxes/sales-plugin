import type { PluginManifest } from '@erxes/core-contract';
import { LOYALTY_ACTIONS, LOYALTY_RECORD_TYPES } from '#/loyalty-manifest.ts';

// Loyalty's automation actions as core's builder shows them (`core.ts` spreads them into the
// manifest): each one's inputs and what it answers. `modules/loyalty/actions.ts` runs them.
// Giving points and setting a tier by hand are core's own actions now.

export const LOYALTY_AUTOMATION_ACTIONS = [
  {
    type: LOYALTY_ACTIONS.earnPoints,
    label: 'Earn loyalty points by a campaign',
    description:
      'What a deal or POS order earns the run’s customer or company under a score campaign’s earning table, in its core wallet',
    subject: 'any',
    fields: [
      {
        key: 'campaignId',
        label: 'Score campaign',
        type: 'plugin_record',
        recordType: LOYALTY_RECORD_TYPES.campaign,
        required: true,
      },
      {
        key: 'rowKeys',
        label: 'Earning rows',
        type: 'plugin_record',
        recordType: LOYALTY_RECORD_TYPES.earnRow,
        dependsOn: 'campaignId',
        multiple: true,
        required: false,
        description: 'Leave empty to use every row',
      },
      {
        key: 'dealId',
        label: 'Deal',
        type: 'text',
        required: false,
        placeholder: 'Insert data → Deal',
        description:
          'The purchase: a deal, or a POS order below; neither earns only fixed bonus rows',
      },
      {
        key: 'orderId',
        label: 'POS order',
        type: 'text',
        required: false,
        placeholder: 'Insert data → POS order',
      },
    ],
    outputs: [
      { key: 'entryId', label: 'Entry', type: 'text' },
      { key: 'points', label: 'Points earned', type: 'number' },
      { key: 'skipped', label: 'Why nothing was earned', type: 'text' },
    ],
  },
  {
    type: LOYALTY_ACTIONS.giveVoucher,
    label: 'Give a voucher',
    description: 'One voucher of a campaign to the run’s customer or company, within its limit',
    subject: 'any',
    fields: [
      {
        key: 'campaignId',
        label: 'Voucher campaign',
        type: 'plugin_record',
        recordType: LOYALTY_RECORD_TYPES.voucherCampaign,
        required: true,
      },
      {
        key: 'validityCount',
        label: 'Works for',
        type: 'number',
        required: false,
        description: 'From when it is given; leave it empty for the campaign’s own term',
      },
      {
        key: 'validityUnit',
        label: 'Unit',
        type: 'select',
        required: false,
        options: [
          { value: 'day', label: 'Days' },
          { value: 'week', label: 'Weeks' },
          { value: 'month', label: 'Months' },
        ],
        description: 'Days when left empty',
      },
    ],
    outputs: [
      { key: 'voucherId', label: 'Voucher', type: 'text' },
      { key: 'expiresAt', label: 'Works until', type: 'date' },
      { key: 'skipped', label: 'Why nothing was given', type: 'text' },
    ],
  },
] satisfies NonNullable<PluginManifest['actions']>;
