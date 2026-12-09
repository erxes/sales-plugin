import type { DataField, PluginManifest } from '@erxes/core-contract';

// What loyalty adds to the manifest (`core.ts` spreads it in): its voucher events, the points
// payment core refused, and their timeline entries, its jobs, and the names of its automation
// actions and of what their inputs pick (`loyalty-actions.ts` holds the actions). Points and
// tiers are core's: core publishes their changes (`core.loyalty.changed`).

export const LOYALTY_EVENTS = {
  voucherIssued: 'sales.loyalty.voucher_issued',
  voucherUsed: 'sales.loyalty.voucher_used',
  voucherReturned: 'sales.loyalty.voucher_returned',
  voucherCancelled: 'sales.loyalty.voucher_cancelled',
  paymentRefused: 'sales.loyalty.payment_refused',
} as const;

/**
 * `<api>/jobs/loyalty.points`: a deal's or POS order's points restated in core after it commits
 * (`modules/loyalty/scores/jobs.ts`).
 */
export const LOYALTY_POINTS_JOB = 'loyalty.points';

/**
 * `<api>/jobs/loyalty.refund`: gives back the points of a voucher or coupon code bought with them
 * that was never given (`modules/loyalty/buying.ts`).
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
  setTier: 'sales.loyalty.set_tier',
  giveVoucher: 'sales.loyalty.give_voucher',
} as const;

/**
 * What the programme, tier and campaign inputs of the actions pick
 * (`GET <api>/automations/records/<type>`).
 */
export const LOYALTY_RECORD_TYPES = {
  program: 'loyalty_program',
  tier: 'loyalty_tier',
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

/** The deal or POS order an event is about. */
const SALE_DATA: DataField[] = [
  { key: 'targetType', label: 'Sale type (deal or pos_order)', type: 'text' },
  { key: 'targetId', label: 'Deal or POS order', type: 'text' },
];

/** A use also names the sale and, for a bonus voucher, the free units. */
const VOUCHER_USE_DATA: DataField[] = [
  ...VOUCHER_DATA,
  ...SALE_DATA,
  { key: 'quantity', label: 'Free units', type: 'number' },
];

/** A refused points payment: the sale, the programme, the points and why (`scores/standing.ts`). */
const PAYMENT_REFUSED_DATA: DataField[] = [
  ...SALE_DATA,
  {
    key: 'programId',
    label: 'Loyalty programme',
    type: 'text',
    recordType: LOYALTY_RECORD_TYPES.program,
  },
  { key: 'points', label: 'Points refused', type: 'number' },
  { key: 'reason', label: 'Why they were refused', type: 'text' },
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
  // A sale stands paid with points core would not take: someone settles what it is owed.
  {
    type: LOYALTY_EVENTS.paymentRefused,
    label: 'Loyalty points payment refused',
    subject: 'customer',
    fields: PAYMENT_REFUSED_DATA,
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
    type: LOYALTY_EVENTS.paymentRefused,
    label: 'Points payment refused',
    icon: 'IconCreditCard',
    color: RED,
  },
] satisfies NonNullable<PluginManifest['activityTypes']>;
