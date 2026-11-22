import { type SQL, sql } from 'drizzle-orm';
import type { OwnerType } from '#/db/schema/loyalty.ts';
import {
  type VALIDITY_UNITS,
  type VOUCHER_TARGETS,
  voucherCampaigns,
  type voucherUses,
  vouchers,
} from '#/db/schema/vouchers.ts';
import { columnsOf } from '#/modules/shared.ts';
import { addMonths } from '../periods.ts';
import type { VOUCHER_STATES } from './schemas.ts';

// When a voucher works and what it reads as. It works until its own end, else its campaign's
// finish date of use, else the campaign's end; never past the finish date of use. An open voucher
// past that reads `expired`, which is never written. The SQL and the JS here say the same.

export type Campaign = typeof voucherCampaigns.$inferSelect;

export type Voucher = typeof vouchers.$inferSelect;

export type Use = typeof voucherUses.$inferSelect;

/** The sale a voucher is on: a deal or a POS order. */
export type VoucherTarget = { targetType: (typeof VOUCHER_TARGETS)[number]; targetId: string };

/** Who on a sale may hold a voucher given to them: its customer, company or member. */
export type Holder = { ownerType: OwnerType; ownerId: string };

type VoucherState = (typeof VOUCHER_STATES)[number];

const DAY_MS = 24 * 60 * 60 * 1000;

/** When the voucher stops working, over `vouchers` joined with `voucherCampaigns`; null: never. */
export const expiresAtSql: SQL<Date | null> = sql`case when ${vouchers.endsAt} is null
  then coalesce(${voucherCampaigns.finishDateOfUse}, ${voucherCampaigns.endDate})
  else least(${vouchers.endsAt}, ${voucherCampaigns.finishDateOfUse}) end`.mapWith(vouchers.endsAt);

/** Its state as the screens show it: an open voucher past its end reads `expired`. */
export const stateSql = sql<VoucherState>`case
  when ${vouchers.status} in ('new', 'held') and ${expiresAtSql} < now() then 'expired'
  else ${vouchers.status} end`;

/** What makes a `VoucherRow` of `vouchers` joined with `voucherCampaigns`. */
export const voucherColumns = {
  ...columnsOf(vouchers),
  campaignTitle: voucherCampaigns.title,
  expiresAt: expiresAtSql,
  state: stateSql,
};

/** When the voucher stops working, as `expiresAtSql` reads it; null: never. */
export const expiresAt = (
  voucher: Pick<Voucher, 'endsAt'>,
  campaign: Pick<Campaign, 'endDate' | 'finishDateOfUse'>,
) => {
  const { finishDateOfUse } = campaign;

  if (!voucher.endsAt) return finishDateOfUse ?? campaign.endDate;

  return finishDateOfUse && finishDateOfUse < voucher.endsAt ? finishDateOfUse : voucher.endsAt;
};

/** The voucher's state at `now`, as `stateSql` reads it. */
export const stateOf = (
  voucher: Pick<Voucher, 'status' | 'endsAt'>,
  campaign: Pick<Campaign, 'endDate' | 'finishDateOfUse'>,
  now = new Date(),
): VoucherState => {
  const end = expiresAt(voucher, campaign);
  const open = voucher.status === 'new' || voucher.status === 'held';

  return open && end !== null && end < now ? 'expired' : voucher.status;
};

type IssuingDates = Pick<
  Campaign,
  'title' | 'status' | 'startDate' | 'endDate' | 'finishDateOfUse'
>;

/** Why the campaign gives no vouchers at `now`, or null while it does. */
export const notIssuing = (campaign: IssuingDates, now: Date) => {
  if (campaign.status !== 'active') return `${campaign.title} is not active`;

  if (campaign.startDate && campaign.startDate > now) {
    return `${campaign.title} has not started yet`;
  }

  if (campaign.endDate && campaign.endDate < now) return `${campaign.title} has ended`;

  // A voucher given now would never work.
  if (campaign.finishDateOfUse && campaign.finishDateOfUse < now) {
    return `${campaign.title}'s vouchers stopped working`;
  }

  return null;
};

/** Whether the campaign gives vouchers: active, and `now` within its dates, an empty side open. */
export const isIssuing = (campaign: IssuingDates, now = new Date()) =>
  notIssuing(campaign, now) === null;

/** `count` days, weeks or months after `from`, as points expire (`addMonths`). */
export const addValidity = (from: Date, count: number, unit: (typeof VALIDITY_UNITS)[number]) => {
  if (unit === 'month') return addMonths(from, count);

  return new Date(from.getTime() + count * (unit === 'week' ? 7 : 1) * DAY_MS);
};

/** What a voucher keeps of its campaign when issued: a later change of the campaign changes none. */
export const termsOf = (campaign: Campaign) => ({
  voucherType: campaign.voucherType,
  kind: campaign.kind,
  value: campaign.value,
  restrictions: campaign.restrictions,
  bonusProductId: campaign.bonusProductId,
  bonusCount: campaign.bonusCount,
});
