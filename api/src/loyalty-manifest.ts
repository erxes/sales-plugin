import type { DataField, PluginManifest } from '@erxes/core-contract';

// What loyalty adds to the manifest (`core.ts` spreads it in): its voucher events, the event of
// a till's points going back, and their timeline entries, its jobs, and the names of its automation actions and of what their inputs
// pick (`loyalty-actions.ts` holds the actions). Points, tiers and accounts are core's: core
// publishes their events (`core.loyalty.*`).

export const LOYALTY_EVENTS = {
  voucherIssued: 'sales.loyalty.voucher_issued',
  voucherUsed: 'sales.loyalty.voucher_used',
  voucherReturned: 'sales.loyalty.voucher_returned',
  voucherCancelled: 'sales.loyalty.voucher_cancelled',
  tillPointsReturned: 'sales.loyalty.till_points_returned',
} as const;

/**
 * `<api>/jobs/loyalty.settle`: a deal's or POS order's points restated in core after it commits
 * (`modules/loyalty/scores/jobs.ts`).
 */
export const LOYALTY_SETTLE_JOB = 'loyalty.settle';

/**
 * `<api>/jobs/loyalty.heal`: hourly per organisation, restates the deals and POS orders changed
 * lately, so a lost job fixes itself (`modules/loyalty/scores/jobs.ts`).
 */
export const LOYALTY_HEAL_JOB = 'loyalty.heal';

/**
 * `<api>/jobs/loyalty.refund`: gives back the points that bought a voucher or a coupon code once
 * it is gone: cancelled, deleted, or never given (`modules/loyalty/buying.ts`).
 */
export const LOYALTY_REFUND_JOB = 'loyalty.refund';

/**
 * `<api>/jobs/loyalty.assign`: hourly per organisation, starts the assignments that are due; a
 * run carries on as one of these per batch (`modules/loyalty/assignments/run.ts`).
 */
export const LOYALTY_ASSIGN_JOB = 'loyalty.assign';

/** The automation actions loyalty answers (`modules/loyalty/actions.ts`). */
export const LOYALTY_ACTIONS = {
  earnPoints: 'sales.loyalty.earn_points',
  giveVoucher: 'sales.loyalty.give_voucher',
} as const;

/** What the campaign inputs of the actions pick (`GET <api>/automations/records/<type>`). */
export const LOYALTY_RECORD_TYPES = {
  campaign: 'loyalty_score_campaign',
  earnRow: 'loyalty_earn_row',
  voucherCampaign: 'loyalty_voucher_campaign',
} as const;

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

/** Points a till took went back: its sale never reached sales (`scores/tillHolds.ts`). */
const TILL_POINTS_DATA: DataField[] = [
  { key: 'orderId', label: 'POS order', type: 'text' },
  { key: 'posId', label: 'POS', type: 'text' },
  { key: 'clientId', label: 'Order on the till', type: 'text' },
  { key: 'walletId', label: 'Wallet', type: 'text' },
  { key: 'points', label: 'Points given back', type: 'number' },
  { key: 'amount', label: 'Money they paid', type: 'number' },
];

export const LOYALTY_EVENT_TYPES = [
  // A trigger: what a customer was given starts the automation that tells them.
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
  {
    type: LOYALTY_EVENTS.tillPointsReturned,
    label: 'Points of a till sale that never reached sales given back',
    subject: 'customer',
    fields: TILL_POINTS_DATA,
  },
] satisfies NonNullable<PluginManifest['events']>;

const GREEN = '#27AE60';
const RED = '#EA475D';
const BLUE = '#3B85F4';
const GREY = '#888888';

export const LOYALTY_ACTIVITY_TYPES = [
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
  {
    type: LOYALTY_EVENTS.tillPointsReturned,
    label: 'Till points given back',
    icon: 'IconCoinOff',
    color: RED,
  },
] satisfies NonNullable<PluginManifest['activityTypes']>;
