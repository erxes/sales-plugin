import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { CAMPAIGN_STATUSES, COUPON_KINDS } from '#/db/schema/coupons.ts';
import {
  OWNER_LIMIT_PERIODS,
  VALIDITY_UNITS,
  VOUCHER_STATUSES,
  VOUCHER_TYPES,
  voucherCampaigns,
  voucherHistory,
  vouchers,
  voucherUses,
} from '#/db/schema/vouchers.ts';
import { Id, Name } from '#/modules/shared.ts';
import { RestrictionsInput } from '../coupons/schemas.ts';

// The shapes every voucher procedure shares. A slice's own shapes (a list's filters, a deal's
// picked voucher) sit in its own file.

const Count = z.int().min(1).max(1_000_000);

const campaignFields = {
  title: Name,
  description: z.string().max(5000).default(''),
  status: z.enum(CAMPAIGN_STATUSES).default('active'),
  /** It issues vouchers from then; null: from the start. */
  startDate: z.coerce.date().nullable().default(null),
  /** It issues vouchers until then; null: with no end. */
  endDate: z.coerce.date().nullable().default(null),
  /** No voucher of it works after this. */
  finishDateOfUse: z.coerce.date().nullable().default(null),
  voucherType: z.enum(VOUCHER_TYPES),
  /** A discount voucher's kind; null for a bonus voucher. */
  kind: z.enum(COUPON_KINDS).nullable().default(null),
  /** A percent up to 100, or a whole amount in the smallest unit; 0 for a bonus voucher. */
  value: z.number().min(0).max(1_000_000_000_000).default(0),
  restrictions: RestrictionsInput.default(RestrictionsInput.parse({})),
  bonusProductId: Id.nullable().default(null),
  bonusCount: Count.nullable().default(null),
  /** Vouchers one owner may get within `ownerLimitPeriod`; null: no limit. */
  ownerLimit: Count.nullable().default(null),
  ownerLimitPeriod: z.enum(OWNER_LIMIT_PERIODS).default('campaign'),
  /** Each voucher works this many units from when it is issued; null: until the campaign ends. */
  validityCount: z.int().min(1).max(1000).nullable().default(null),
  validityUnit: z.enum(VALIDITY_UNITS).default('month'),
  /** Points an owner pays for one voucher; null: not for sale. */
  buyScore: z.int().min(1).max(1_000_000_000).nullable().default(null),
  /** The programme whose points buy a voucher; needed with `buyScore`. */
  buyProgramId: Id.nullable().default(null),
};

export const VoucherCampaignInput = z.object(campaignFields);

export type VoucherCampaignInput = z.infer<typeof VoucherCampaignInput>;

/** Only the fields sent change; the campaign as it ends up is checked whole. */
export const VoucherCampaignUpdate = z
  .object({
    title: campaignFields.title,
    description: z.string().max(5000),
    status: z.enum(CAMPAIGN_STATUSES),
    startDate: z.coerce.date().nullable(),
    endDate: z.coerce.date().nullable(),
    finishDateOfUse: z.coerce.date().nullable(),
    voucherType: z.enum(VOUCHER_TYPES),
    kind: z.enum(COUPON_KINDS).nullable(),
    value: z.number().min(0).max(1_000_000_000_000),
    restrictions: RestrictionsInput,
    bonusProductId: Id.nullable(),
    bonusCount: Count.nullable(),
    ownerLimit: Count.nullable(),
    ownerLimitPeriod: z.enum(OWNER_LIMIT_PERIODS),
    validityCount: z.int().min(1).max(1000).nullable(),
    validityUnit: z.enum(VALIDITY_UNITS),
    buyScore: z.int().min(1).max(1_000_000_000).nullable(),
    buyProgramId: Id.nullable(),
  })
  .partial()
  .extend({ id: Id });

export const VoucherCampaignRow = createSelectSchema(voucherCampaigns, {
  restrictions: RestrictionsInput,
}).omit({ orgId: true });

/** A voucher's state as the screens show it: an open one past its end reads `expired`. */
export const VOUCHER_STATES = [...VOUCHER_STATUSES, 'expired'] as const;

export const VoucherState = z.enum(VOUCHER_STATES);

/** A voucher with its campaign's title, when it stops working and its state. */
export const VoucherRow = createSelectSchema(vouchers, { restrictions: RestrictionsInput })
  .omit({ orgId: true })
  .extend({
    campaignTitle: z.string(),
    /** Its own end, else its campaign's; the campaign's finish date of use closes both. Null: never. */
    expiresAt: z.date().nullable(),
    state: VoucherState,
  });

export type VoucherRow = z.infer<typeof VoucherRow>;

/** A sale the voucher is on; the products it covers there are the pricing's own. */
export const VoucherUseRow = createSelectSchema(voucherUses).omit({
  orgId: true,
  coveredProductIds: true,
});

export const VoucherHistoryRow = createSelectSchema(voucherHistory).omit({ orgId: true });
