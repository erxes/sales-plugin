import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { audit } from '#/db/core-functions.ts';
import { OWNER_TYPES } from '#/db/schema/loyalty.ts';
import { voucherCampaigns } from '#/db/schema/vouchers.ts';
import { reads, readsCore, writes } from '#/orpc.ts';
import { CountedCursorPage, CursorPage, found, Id, Ids, inSequence } from '#/modules/shared.ts';
import { buy } from './buy.ts';
import {
  cancelVoucher,
  extendVoucher,
  issueVouchers,
  markVoucherUsed,
  queueBoughtRefund,
  refuse,
} from './lifecycle.ts';
import {
  countOf,
  detailOf,
  pageOf,
  removeUnused,
  rowOf,
  searchCondition,
  VoucherFilters,
} from './queries.ts';
import { VoucherHistoryRow, VoucherRow, VoucherUseRow } from './schemas.ts';

// The vouchers members give, look up and change by hand. An owner's vouchers (a customer's
// Loyalty tab, a deal's picker) are `list` with `ownerType` and `ownerId`.

const view = permission('voucher.view');
const give = permission('voucher.issue');

const Note = z.string().trim().min(1).max(500);

/** Newest first, by cursor, with the count of every match; core matches a search against owners first. */
const list = readsCore(view)
  .route({
    summary: "List vouchers, or one owner's, newest first, searched by owner or campaign, paged",
  })
  .input(
    VoucherFilters.extend({ cursor: Id.optional(), limit: z.int().min(1).max(100).default(30) }),
  )
  .output(CountedCursorPage(VoucherRow))
  .handler(async ({ input, context: { member, inOrg } }) => {
    const search = await searchCondition(member.orgId, input);

    return inOrg(async (tx) => {
      const { where, ...page } = await pageOf(tx, member.userId, input, search);

      return { ...page, totalCount: await countOf(tx, where) };
    });
  });

const VoucherDetail = VoucherRow.extend({
  uses: z.array(VoucherUseRow),
  history: z.array(VoucherHistoryRow),
});

/** The voucher with the sales it is on and what happened to it, oldest first. */
const get = reads(view)
  .route({ summary: 'Get one voucher with the sales it is on and its history, oldest first' })
  .input(z.object({ id: Id }))
  .output(VoucherDetail)
  .handler(({ input, context: { tx } }) => detailOf(tx, input.id));

const Refused = z.object({
  ownerType: z.enum(OWNER_TYPES),
  ownerId: z.string(),
  reason: z.string(),
});

/**
 * Gives each owner one voucher of the campaign. Owners at its limit are skipped with why; asked
 * for one owner, that owner at the limit refuses the request.
 */
const issue = writes(give)
  .route({
    summary: 'Give up to 500 owners a voucher of a campaign each; those at its limit are skipped',
  })
  .input(
    z.object({
      campaignId: Id,
      ownerType: z.enum(OWNER_TYPES),
      ownerIds: z.array(Id).min(1).max(500),
      /** Its own end; none: the campaign's validity from now, else the campaign's dates. */
      endsAt: z.coerce.date().nullable().default(null),
    }),
  )
  .output(z.object({ issued: z.array(z.string()), refused: z.array(Refused) }))
  .handler(async ({ input, context: { tx, member } }) => {
    const campaign = found('voucher campaign')(
      await tx
        .select({ id: voucherCampaigns.id, title: voucherCampaigns.title })
        .from(voucherCampaigns)
        .where(eq(voucherCampaigns.id, input.campaignId)),
    );

    const owners = input.ownerIds.map((ownerId) => ({ ownerType: input.ownerType, ownerId }));

    const { issued, refused } = await issueVouchers(tx, member.orgId, campaign, owners, {
      by: member,
      source: 'manual',
      endsAt: input.endsAt,
    });

    const [one] = refused;

    if (one && new Set(input.ownerIds).size === 1) throw refuse(one.reason);

    if (issued.length) {
      await audit(tx, member.userId, {
        action: 'voucher.issued',
        targetType: 'voucher_campaign',
        targetId: campaign.id,
        label: campaign.title,
        changes: {
          ownerType: input.ownerType,
          ownerIds: issued.map((voucher) => voucher.ownerId),
          endsAt: input.endsAt,
        },
      });
    }

    return { issued: issued.map((voucher) => voucher.id), refused };
  });

/** Takes back an unused voucher, saying why. */
const cancel = writes(give)
  .route({ summary: 'Cancel an unused voucher with a reason' })
  .input(z.object({ id: Id, reason: Note }))
  .output(VoucherRow)
  .handler(async ({ input, context: { tx, member } }) => {
    await cancelVoucher(tx, { voucherId: input.id, reason: input.reason, by: member });

    const row = await rowOf(tx, input.id);

    await audit(tx, member.userId, {
      action: 'voucher.cancelled',
      targetType: 'voucher',
      targetId: row.id,
      label: row.campaignTitle,
      changes: { reason: input.reason },
    });

    return row;
  });

/** Records an unused voucher as used outside sales, saying where. */
const markUsed = writes(give)
  .route({ summary: 'Mark an unused voucher as used outside sales, with a note on where' })
  .input(z.object({ id: Id, note: Note }))
  .output(VoucherRow)
  .handler(async ({ input, context: { tx, member } }) => {
    await markVoucherUsed(tx, { voucherId: input.id, note: input.note, by: member });

    const row = await rowOf(tx, input.id);

    await audit(tx, member.userId, {
      action: 'voucher.marked_used',
      targetType: 'voucher',
      targetId: row.id,
      label: row.campaignTitle,
      changes: { note: input.note },
    });

    return row;
  });

/** Moves an unused or held voucher's end later, never past its campaign's finish date of use. */
const extend = writes(give)
  .route({ summary: "Move a voucher's end date later, never past its campaign's last day of use" })
  .input(z.object({ id: Id, endsAt: z.coerce.date() }))
  .output(VoucherRow)
  .handler(async ({ input, context: { tx, member } }) => {
    const before = await rowOf(tx, input.id);

    await extendVoucher(tx, { voucherId: input.id, endsAt: input.endsAt, by: member });

    const row = await rowOf(tx, input.id);

    await audit(tx, member.userId, {
      action: 'voucher.extended',
      targetType: 'voucher',
      targetId: row.id,
      label: row.campaignTitle,
      changes: { from: before.expiresAt, to: row.expiresAt },
    });

    return row;
  });

/** Deletes the vouchers nothing ever used, with their history; names the ones it kept. */
const remove = writes(give)
  .route({ summary: 'Delete vouchers never used, with their history; returns the ones it kept' })
  .input(z.object({ ids: Ids.min(1) }))
  .output(z.object({ removed: z.array(z.string()), kept: z.array(z.string()) }))
  .handler(async ({ input, context: { tx, member } }) => {
    const { removed, kept } = await removeUnused(tx, input.ids);

    // Points that bought one come back to its owner.
    await inSequence(
      removed.filter((row) => row.source === 'purchase'),
      (row) => queueBoughtRefund(tx, { ...row, orgId: member.orgId }, 'deleted unused'),
    );

    await inSequence(removed, (row) =>
      audit(tx, member.userId, {
        action: 'voucher.removed',
        targetType: 'voucher',
        targetId: row.id,
        label: row.title,
        changes: { ownerType: row.ownerType, ownerId: row.ownerId },
      }),
    );

    return { removed: removed.map((row) => row.id), kept };
  });

/** The vouchers the filters and search match, a page at a time, for the UI to write a spreadsheet. */
const exportVouchers = readsCore(permission('voucher.export'))
  .route({
    summary: 'Export the vouchers the filters and search match, newest first, up to 1000 a page',
  })
  .input(
    VoucherFilters.extend({ cursor: Id.optional(), limit: z.int().min(1).max(1000).default(500) }),
  )
  .output(CursorPage(VoucherRow))
  .handler(async ({ input, context: { member, inOrg } }) => {
    const search = await searchCondition(member.orgId, input);

    return inOrg(async (tx) => {
      const { where: _where, ...page } = await pageOf(tx, member.userId, input, search);

      return page;
    });
  });

export const voucherProcedures = {
  list,
  get,
  issue,
  cancel,
  markUsed,
  extend,
  remove,
  export: exportVouchers,
  buy,
};
