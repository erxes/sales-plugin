import type { PluginManifest } from '@erxes/core-contract';
import { LOYALTY_ACTIONS, LOYALTY_RECORD_TYPES } from '#/loyalty-manifest.ts';

// Loyalty's automation actions as core's builder shows them (`core.ts` spreads them into the
// manifest): each one's inputs and what it answers. `modules/loyalty/actions.ts` runs them.

export const LOYALTY_AUTOMATION_ACTIONS = [
  {
    type: LOYALTY_ACTIONS.givePoints,
    label: 'Give loyalty points',
    description: 'A set number of points into a wallet of the run’s customer or company',
    subject: 'any',
    fields: [
      {
        key: 'walletId',
        label: 'Wallet',
        type: 'plugin_record',
        recordType: LOYALTY_RECORD_TYPES.wallet,
        required: true,
      },
      { key: 'points', label: 'Points', type: 'number', required: true },
      { key: 'description', label: 'Description', type: 'text', required: false },
    ],
    outputs: [
      { key: 'entryId', label: 'Entry', type: 'text' },
      { key: 'points', label: 'Points given', type: 'number' },
      { key: 'balance', label: 'Balance after', type: 'number' },
      { key: 'skipped', label: 'Why nothing was given', type: 'text' },
    ],
  },
  {
    type: LOYALTY_ACTIONS.earnPoints,
    label: 'Earn loyalty points by a campaign',
    description:
      'What a deal or POS order earns the run’s customer or company under a score campaign’s earning table',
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
    type: LOYALTY_ACTIONS.setTier,
    label: 'Set loyalty tier',
    description: 'A fixed tier, or the tier whose amount band holds the purchase',
    subject: 'any',
    fields: [
      {
        key: 'walletId',
        label: 'Wallet',
        type: 'plugin_record',
        recordType: LOYALTY_RECORD_TYPES.wallet,
        required: true,
      },
      {
        key: 'tier',
        label: 'Tier',
        type: 'plugin_record',
        recordType: LOYALTY_RECORD_TYPES.tier,
        dependsOn: 'walletId',
        required: false,
        description: 'A fixed tier; leave it empty to pick by amount',
      },
      {
        key: 'keepHigherTier',
        label: 'Keep a higher tier',
        type: 'boolean',
        required: false,
        description: 'An owner whose tier would go down keeps it',
      },
      {
        key: 'bands',
        label: 'Amount bands',
        type: 'json',
        required: false,
        description:
          '[{ "tier": "<tier key>", "min": 0, "max": 100000 }]; the higher tier wins where they meet',
      },
      {
        key: 'totalAmount',
        label: 'Amount',
        type: 'text',
        required: false,
        placeholder: 'Insert data → Amount',
      },
      { key: 'startDate', label: 'Bands start', type: 'date', required: false },
      { key: 'endDate', label: 'Bands end', type: 'date', required: false },
    ],
    outputs: [
      { key: 'changed', label: 'Changed', type: 'boolean' },
      { key: 'fromTier', label: 'Previous tier', type: 'text' },
      { key: 'toTier', label: 'New tier', type: 'text' },
      { key: 'skipped', label: 'Why nothing changed', type: 'text' },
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
