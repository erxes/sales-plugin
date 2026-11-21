import type { DataField, PluginManifest } from '@erxes/core-contract';

// What loyalty adds to the manifest (`core.ts` spreads it in): its events, their timeline
// entries, the record timeline of an account, its automation actions and its period job.

export const LOYALTY_EVENTS = {
  pointsAdded: 'sales.loyalty.points_added',
  pointsSpent: 'sales.loyalty.points_spent',
  pointsRefunded: 'sales.loyalty.points_refunded',
  pointsExpired: 'sales.loyalty.points_expired',
  pointsReset: 'sales.loyalty.points_reset',
  tierChanged: 'sales.loyalty.tier_changed',
  tierReset: 'sales.loyalty.tier_reset',
  accountFrozen: 'sales.loyalty.account_frozen',
  accountUnfrozen: 'sales.loyalty.account_unfrozen',
} as const;

/** A loyalty account's Activity tab in core. */
export const LOYALTY_TIMELINE = 'sales.loyalty_account';

/** `<api>/jobs/loyalty.periods`: hourly per organisation, releases, expires and resets (`modules/loyalty/runs.ts`). */
export const LOYALTY_PERIOD_JOB = 'loyalty.periods';

/**
 * `<api>/jobs/loyalty.assign`: hourly per organisation, starts the assignments that are due; a
 * run carries on as one of these per batch (`modules/loyalty/assignments/run.ts`).
 */
export const LOYALTY_ASSIGN_JOB = 'loyalty.assign';

/** The automation actions loyalty answers (`modules/loyalty/actions.ts`). */
export const LOYALTY_ACTIONS = {
  givePoints: 'sales.loyalty.give_points',
  earnPoints: 'sales.loyalty.earn_points',
  setTier: 'sales.loyalty.set_tier',
} as const;

/** What the wallet and tier inputs of the actions pick (`GET <api>/automations/records/<type>`). */
export const LOYALTY_RECORD_TYPES = {
  wallet: 'loyalty_wallet',
  tier: 'loyalty_tier',
  campaign: 'loyalty_score_campaign',
  earnRow: 'loyalty_earn_row',
} as const;

const POINTS_DATA: DataField[] = [
  { key: 'walletId', label: 'Wallet', type: 'text', recordType: LOYALTY_RECORD_TYPES.wallet },
  { key: 'walletName', label: 'Wallet name', type: 'text' },
  { key: 'points', label: 'Points', type: 'number' },
  { key: 'balance', label: 'Balance after', type: 'number' },
];

/** What "Tier changed" carries: automation conditions pick the wallet, tier and direction. */
const TIER_DATA: DataField[] = [
  { key: 'walletId', label: 'Wallet', type: 'text', recordType: LOYALTY_RECORD_TYPES.wallet },
  { key: 'walletName', label: 'Wallet name', type: 'text' },
  { key: 'fromTier', label: 'Previous tier', type: 'text' },
  { key: 'fromTierName', label: 'Previous tier name', type: 'text' },
  { key: 'toTier', label: 'New tier', type: 'text' },
  { key: 'toTierName', label: 'New tier name', type: 'text' },
  { key: 'direction', label: 'Direction (up or down)', type: 'text' },
];

export const LOYALTY_EVENT_TYPES = [
  { type: LOYALTY_EVENTS.pointsAdded, label: 'Loyalty points added', fields: POINTS_DATA },
  { type: LOYALTY_EVENTS.pointsSpent, label: 'Loyalty points spent', fields: POINTS_DATA },
  { type: LOYALTY_EVENTS.pointsRefunded, label: 'Loyalty points refunded', fields: POINTS_DATA },
  { type: LOYALTY_EVENTS.pointsExpired, label: 'Loyalty points expired', fields: POINTS_DATA },
  { type: LOYALTY_EVENTS.pointsReset, label: 'Loyalty balance reset', fields: POINTS_DATA },
  // The only loyalty trigger: a period reset moves everyone at once, so it is its own event.
  {
    type: LOYALTY_EVENTS.tierChanged,
    label: 'Loyalty tier changed',
    subject: 'customer',
    fields: TIER_DATA,
  },
  { type: LOYALTY_EVENTS.tierReset, label: 'Loyalty tier reset', fields: TIER_DATA },
  { type: LOYALTY_EVENTS.accountFrozen, label: 'Loyalty account frozen' },
  { type: LOYALTY_EVENTS.accountUnfrozen, label: 'Loyalty account unfrozen' },
] satisfies NonNullable<PluginManifest['events']>;

const GREEN = '#27AE60';
const RED = '#EA475D';
const BLUE = '#3B85F4';
const GREY = '#888888';
const PURPLE = '#7C3AED';

export const LOYALTY_ACTIVITY_TYPES = [
  { type: LOYALTY_EVENTS.pointsAdded, label: 'Points added', icon: 'IconCoins', color: GREEN },
  { type: LOYALTY_EVENTS.pointsSpent, label: 'Points spent', icon: 'IconCoins', color: BLUE },
  {
    type: LOYALTY_EVENTS.pointsRefunded,
    label: 'Points refunded',
    icon: 'IconArrowBackUp',
    color: GREY,
  },
  { type: LOYALTY_EVENTS.pointsExpired, label: 'Points expired', icon: 'IconClock', color: RED },
  { type: LOYALTY_EVENTS.pointsReset, label: 'Balance reset', icon: 'IconRefresh', color: GREY },
  { type: LOYALTY_EVENTS.tierChanged, label: 'Tier changed', icon: 'IconAward', color: PURPLE },
  { type: LOYALTY_EVENTS.tierReset, label: 'Tier reset', icon: 'IconAward', color: GREY },
  { type: LOYALTY_EVENTS.accountFrozen, label: 'Account frozen', icon: 'IconLock', color: RED },
  {
    type: LOYALTY_EVENTS.accountUnfrozen,
    label: 'Account unfrozen',
    icon: 'IconLockOpen',
    color: GREEN,
  },
] satisfies NonNullable<PluginManifest['activityTypes']>;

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
] satisfies NonNullable<PluginManifest['actions']>;
