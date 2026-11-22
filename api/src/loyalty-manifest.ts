import type { DataField, PluginManifest } from '@erxes/core-contract';

// What loyalty adds to the manifest (`core.ts` spreads it in): its events, their timeline
// entries, the record timeline of an account, its jobs, and the names of its automation actions
// and of what their inputs pick (`loyalty-actions.ts` holds the actions).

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
  voucherIssued: 'sales.loyalty.voucher_issued',
  voucherUsed: 'sales.loyalty.voucher_used',
  voucherReturned: 'sales.loyalty.voucher_returned',
  voucherCancelled: 'sales.loyalty.voucher_cancelled',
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
  giveVoucher: 'sales.loyalty.give_voucher',
} as const;

/**
 * What the wallet, tier and campaign inputs of the actions and conditions pick
 * (`GET <api>/automations/records/<type>`).
 */
export const LOYALTY_RECORD_TYPES = {
  wallet: 'loyalty_wallet',
  tier: 'loyalty_tier',
  campaign: 'loyalty_score_campaign',
  earnRow: 'loyalty_earn_row',
  voucherCampaign: 'loyalty_voucher_campaign',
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

/** What the voucher events carry (`modules/loyalty/vouchers/history.ts`). */
const VOUCHER_DATA: DataField[] = [
  { key: 'voucherId', label: 'Voucher', type: 'text' },
  {
    key: 'campaignId',
    label: 'Voucher campaign',
    type: 'text',
    recordType: LOYALTY_RECORD_TYPES.voucherCampaign,
  },
  { key: 'campaignTitle', label: 'Voucher campaign title', type: 'text' },
  { key: 'voucherType', label: 'Voucher type (discount or bonus)', type: 'text' },
  { key: 'expiresAt', label: 'Works until', type: 'date' },
];

/** A use also names the sale and, for a bonus voucher, the free units. */
const VOUCHER_USE_DATA: DataField[] = [
  ...VOUCHER_DATA,
  { key: 'targetType', label: 'Sale type (deal or pos_order)', type: 'text' },
  { key: 'targetId', label: 'Deal or POS order', type: 'text' },
  { key: 'quantity', label: 'Free units', type: 'number' },
];

export const LOYALTY_EVENT_TYPES = [
  { type: LOYALTY_EVENTS.pointsAdded, label: 'Loyalty points added', fields: POINTS_DATA },
  { type: LOYALTY_EVENTS.pointsSpent, label: 'Loyalty points spent', fields: POINTS_DATA },
  { type: LOYALTY_EVENTS.pointsRefunded, label: 'Loyalty points refunded', fields: POINTS_DATA },
  { type: LOYALTY_EVENTS.pointsExpired, label: 'Loyalty points expired', fields: POINTS_DATA },
  { type: LOYALTY_EVENTS.pointsReset, label: 'Loyalty balance reset', fields: POINTS_DATA },
  // A trigger: a period reset moves everyone at once, so it is its own event.
  {
    type: LOYALTY_EVENTS.tierChanged,
    label: 'Loyalty tier changed',
    subject: 'customer',
    fields: TIER_DATA,
  },
  { type: LOYALTY_EVENTS.tierReset, label: 'Loyalty tier reset', fields: TIER_DATA },
  { type: LOYALTY_EVENTS.accountFrozen, label: 'Loyalty account frozen' },
  { type: LOYALTY_EVENTS.accountUnfrozen, label: 'Loyalty account unfrozen' },
  // A trigger too: what a customer was given starts the automation that tells them.
  {
    type: LOYALTY_EVENTS.voucherIssued,
    label: 'Loyalty voucher given',
    subject: 'customer',
    record: 'Voucher',
    fields: VOUCHER_DATA,
  },
  {
    type: LOYALTY_EVENTS.voucherUsed,
    label: 'Loyalty voucher used',
    record: 'Voucher',
    fields: VOUCHER_USE_DATA,
  },
  {
    type: LOYALTY_EVENTS.voucherReturned,
    label: 'Loyalty voucher returned',
    record: 'Voucher',
    fields: VOUCHER_USE_DATA,
  },
  {
    type: LOYALTY_EVENTS.voucherCancelled,
    label: 'Loyalty voucher cancelled',
    record: 'Voucher',
    fields: VOUCHER_DATA,
  },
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
  { type: LOYALTY_EVENTS.voucherIssued, label: 'Voucher given', icon: 'IconTicket', color: GREEN },
  { type: LOYALTY_EVENTS.voucherUsed, label: 'Voucher used', icon: 'IconTicket', color: BLUE },
  {
    type: LOYALTY_EVENTS.voucherReturned,
    label: 'Voucher returned',
    icon: 'IconArrowBackUp',
    color: GREY,
  },
  {
    type: LOYALTY_EVENTS.voucherCancelled,
    label: 'Voucher cancelled',
    icon: 'IconTicketOff',
    color: RED,
  },
] satisfies NonNullable<PluginManifest['activityTypes']>;
