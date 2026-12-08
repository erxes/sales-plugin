import { escapeLike } from '@erxes/plugin-sdk/filter';
import { ORPCError } from '@orpc/server';
import { and, count, desc, eq, ilike, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { audit } from '#/db/core-functions.ts';
import { loyaltyAssignments } from '#/db/schema/assignments.ts';
import { VOUCHER_TYPES, voucherCampaigns, vouchers } from '#/db/schema/vouchers.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import { columnsOf, CursorPage, found, Id, Ids, inSequence } from '#/modules/shared.ts';
import { CampaignFilters, RestrictionsInput } from '../coupons/schemas.ts';
import { liveProgram, listedProgram, salesPrograms, type Program } from '../programs.ts';
import { refuse } from './lifecycle.ts';
import { VoucherCampaignInput, VoucherCampaignRow, VoucherCampaignUpdate } from './schemas.ts';

const view = permission('voucher.view');
const manage = permission('voucher.manage');
const columns = columnsOf(voucherCampaigns);
const one = found('voucher campaign');

/**
 * Refuses a campaign that can't run: its end before its start, vouchers that stop working before
 * it stops issuing them, a discount that takes nothing or over 100%, part of the smallest unit, a
 * bonus without its product and count, spends the wrong way round, or points without a programme.
 */
export const assertCampaign = (campaign: VoucherCampaignInput) => {
  const { startDate, endDate, finishDateOfUse } = campaign;

  if (startDate && endDate && startDate > endDate) {
    throw refuse('The end date must be after the start date');
  }

  if (finishDateOfUse && endDate && endDate > finishDateOfUse) {
    throw refuse('The finish date of use must be after the end date');
  }

  if (campaign.voucherType === 'discount') {
    if (!campaign.kind) throw refuse('Choose whether the voucher takes an amount or a percent');

    if (campaign.value <= 0) throw refuse('A discount voucher must take something off');

    if (campaign.kind === 'percent' && campaign.value > 100) {
      throw refuse('A percent voucher takes at most 100%');
    }

    if (campaign.kind === 'amount' && !Number.isInteger(campaign.value)) {
      throw refuse('An amount is a whole number of the smallest unit');
    }
  }

  if (campaign.voucherType === 'bonus' && (!campaign.bonusProductId || !campaign.bonusCount)) {
    throw refuse('Choose the bonus product and how many units the voucher gives');
  }

  const { minimumSpend, maximumSpend } = campaign.restrictions;

  if (minimumSpend !== null && maximumSpend !== null && minimumSpend > maximumSpend) {
    throw refuse('The minimum spend must be under the maximum spend');
  }

  if (campaign.buyScore !== null && !campaign.buyProgramId) {
    throw refuse('Choose the programme whose points buy a voucher');
  }
};

/**
 * Drops what a campaign's vouchers never use: a bonus voucher's kind, value and restrictions (it
 * gives its product on any of the owner's sales), a discount voucher's bonus product, and the
 * programme of a campaign that sells nothing for points.
 */
export const normalised = <T extends VoucherCampaignInput>(campaign: T): T => {
  const typed =
    campaign.voucherType === 'bonus'
      ? { ...campaign, kind: null, value: 0, restrictions: RestrictionsInput.parse({}) }
      : { ...campaign, bonusProductId: null, bonusCount: null };

  return typed.buyScore === null ? { ...typed, buyProgramId: null } : typed;
};

/** The programme that sells vouchers is a live one of this organisation. */
/** Core's programmes for sales when the campaign sells for points; asks core only then. */
const programsFor = (orgId: string, buyProgramId: string | null | undefined) =>
  buyProgramId ? salesPrograms(orgId) : Promise.resolve([]);

/** A programme its points buy vouchers from: live when chosen, still listed for sales after. */
const assertBuyProgram = (programs: Program[], buyProgramId: string | null, chosen: boolean) => {
  if (buyProgramId) (chosen ? liveProgram : listedProgram)(programs, buyProgramId);
};

/** A campaign with how many vouchers it has given, cancelled ones too, and how many were used. */
const CountedCampaign = VoucherCampaignRow.extend({
  issuedCount: z.number(),
  usedCount: z.number(),
});

const withCounts = async <T extends { id: string }>(tx: Tx, campaigns: T[]) => {
  const counts = campaigns.length
    ? await tx
        .select({
          campaignId: vouchers.campaignId,
          issuedCount: count(),
          usedCount: sql<number>`count(*) filter (where ${eq(vouchers.status, 'used')})`.mapWith(
            Number,
          ),
        })
        .from(vouchers)
        .where(
          inArray(
            vouchers.campaignId,
            campaigns.map(({ id }) => id),
          ),
        )
        .groupBy(vouchers.campaignId)
    : [];

  const byCampaign = new Map(counts.map((row) => [row.campaignId, row]));

  return campaigns.map((campaign) => ({
    ...campaign,
    issuedCount: byCampaign.get(campaign.id)?.issuedCount ?? 0,
    usedCount: byCampaign.get(campaign.id)?.usedCount ?? 0,
  }));
};

/** Newest first; `nextCursor` is the id to pass for the next page. */
const list = reads(view)
  .route({
    summary: 'List voucher campaigns with issued and used counts, newest first, by title, paged',
  })
  .input(
    CampaignFilters.extend({
      voucherType: z.enum(VOUCHER_TYPES).optional(),
      cursor: Id.optional(),
      limit: z.int().min(1).max(100).default(30),
    }),
  )
  .output(CursorPage(CountedCampaign))
  .handler(async ({ input: { cursor, limit, search, status, voucherType }, context: { tx } }) => {
    const after = cursor
      ? sql`(${voucherCampaigns.createdAt}, ${voucherCampaigns.id}) < (select created_at, id from ${voucherCampaigns} where id = ${cursor})`
      : undefined;

    const rows = await tx
      .select(columns)
      .from(voucherCampaigns)
      .where(
        and(
          search ? ilike(voucherCampaigns.title, `%${escapeLike(search)}%`) : undefined,
          status ? eq(voucherCampaigns.status, status) : undefined,
          voucherType ? eq(voucherCampaigns.voucherType, voucherType) : undefined,
          after,
        ),
      )
      .orderBy(desc(voucherCampaigns.createdAt), desc(voucherCampaigns.id))
      .limit(limit + 1);

    const items = rows.slice(0, limit);

    return {
      items: await withCounts(tx, items),
      nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null,
    };
  });

const get = reads(view)
  .route({
    summary: 'Get one voucher campaign with how many vouchers it issued and how many were used',
  })
  .input(z.object({ id: Id }))
  .output(CountedCampaign)
  .handler(async ({ input, context: { tx } }) =>
    one(
      await withCounts(
        tx,
        await tx.select(columns).from(voucherCampaigns).where(eq(voucherCampaigns.id, input.id)),
      ),
    ),
  );

const create = callsCore(manage)
  .route({
    summary: 'Create a voucher campaign: a discount or bonus product, its dates and limits',
  })
  .input(VoucherCampaignInput)
  .output(VoucherCampaignRow)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const values = normalised(input);

    assertCampaign(values);
    assertBuyProgram(
      await programsFor(member.orgId, values.buyProgramId),
      values.buyProgramId,
      true,
    );

    return inOrg(async (tx) => {
      const campaign = one(
        await tx
          .insert(voucherCampaigns)
          .values({ ...values, orgId: member.orgId, createdBy: member.userId })
          .returning(columns),
      );

      await audit(tx, member.userId, {
        action: 'voucher_campaign.created',
        targetType: 'voucher_campaign',
        targetId: campaign.id,
        label: campaign.title,
      });

      return campaign;
    });
  });

const hasVouchers = async (tx: Tx, campaignId: string) =>
  (
    await tx
      .select({ id: vouchers.id })
      .from(vouchers)
      .where(eq(vouchers.campaignId, campaignId))
      .limit(1)
  ).length > 0;

/**
 * Changes the fields sent; the campaign as it ends up must still run. A voucher keeps what its
 * campaign gave it, so the campaign can change freely but for its type, which stays once it has
 * given one. A programme archived since it was chosen stays until the sale moves to another.
 */
const update = callsCore(manage)
  .route({
    summary: 'Change the fields sent on a voucher campaign; its type stays once it gave a voucher',
  })
  .input(VoucherCampaignUpdate)
  .output(VoucherCampaignRow)
  .handler(async ({ input: { id, ...changes }, context: { member, inOrg } }) => {
    const [current] = await withOrg(member.orgId, (tx) =>
      tx
        .select({ buyProgramId: voucherCampaigns.buyProgramId })
        .from(voucherCampaigns)
        .where(eq(voucherCampaigns.id, id)),
    );

    const programs = await programsFor(
      member.orgId,
      changes.buyProgramId === undefined ? current?.buyProgramId : changes.buyProgramId,
    );

    return inOrg(async (tx) => {
      // Locked, as issuing locks it: no voucher is given while its type changes.
      const before = one(
        await tx
          .select(columns)
          .from(voucherCampaigns)
          .where(eq(voucherCampaigns.id, id))
          .for('update'),
      );

      const after = normalised({ ...before, ...changes });

      if (after.voucherType !== before.voucherType && (await hasVouchers(tx, id))) {
        throw new ORPCError('CONFLICT', {
          message: `${before.title} has given vouchers, so it stays a ${before.voucherType} campaign`,
        });
      }

      assertCampaign(after);

      assertBuyProgram(programs, after.buyProgramId, after.buyProgramId !== before.buyProgramId);

      const { kind, value, restrictions, bonusProductId, bonusCount, buyProgramId } = after;

      const campaign = one(
        await tx
          .update(voucherCampaigns)
          .set({
            ...changes,
            kind,
            value,
            restrictions,
            bonusProductId,
            bonusCount,
            buyProgramId,
            updatedBy: member.userId,
          })
          .where(eq(voucherCampaigns.id, id))
          .returning(columns),
      );

      await audit(tx, member.userId, {
        action: 'voucher_campaign.changed',
        targetType: 'voucher_campaign',
        targetId: id,
        label: campaign.title,
        changes,
      });

      return campaign;
    });
  });

/** The campaigns among `ids` that gave a voucher or that an assignment gives vouchers of. */
const campaignsInUse = async (tx: Tx, ids: string[]) => {
  const given = await tx
    .selectDistinct({ id: vouchers.campaignId })
    .from(vouchers)
    .where(inArray(vouchers.campaignId, ids));

  const assigned = await tx
    .selectDistinct({ id: loyaltyAssignments.voucherCampaignId })
    .from(loyaltyAssignments)
    .where(inArray(loyaltyAssignments.voucherCampaignId, ids));

  return new Set([...given, ...assigned].map((row) => row.id));
};

/**
 * Deletes campaigns that gave no voucher and that no assignment names; the rest go to the trash,
 * keeping their vouchers' history.
 */
const remove = writes(manage)
  .route({
    summary: 'Delete voucher campaigns not in use; move those that gave vouchers to the trash',
  })
  .input(z.object({ ids: Ids.min(1) }))
  .output(z.object({ removed: z.array(z.string()), trashed: z.array(z.string()) }))
  .handler(async ({ input, context: { tx, member } }) => {
    // Locked first, so a voucher or an assignment can't name one between the check and the delete.
    const locked = await tx
      .select({ id: voucherCampaigns.id })
      .from(voucherCampaigns)
      .where(inArray(voucherCampaigns.id, input.ids))
      .for('update');

    const ids = locked.map((row) => row.id);
    const inUse = await campaignsInUse(tx, ids);
    const trashIds = ids.filter((id) => inUse.has(id));
    const removeIds = ids.filter((id) => !inUse.has(id));

    const trashed = trashIds.length
      ? await tx
          .update(voucherCampaigns)
          .set({ status: 'trash', updatedBy: member.userId })
          .where(inArray(voucherCampaigns.id, trashIds))
          .returning({ id: voucherCampaigns.id, title: voucherCampaigns.title })
      : [];

    const removed = removeIds.length
      ? await tx
          .delete(voucherCampaigns)
          .where(inArray(voucherCampaigns.id, removeIds))
          .returning({ id: voucherCampaigns.id, title: voucherCampaigns.title })
      : [];

    const audited = [
      ...trashed.map((row) => ({ ...row, action: 'voucher_campaign.trashed' })),
      ...removed.map((row) => ({ ...row, action: 'voucher_campaign.removed' })),
    ];

    await inSequence(audited, (row) =>
      audit(tx, member.userId, {
        action: row.action,
        targetType: 'voucher_campaign',
        targetId: row.id,
        label: row.title,
      }),
    );

    return { removed: removed.map((row) => row.id), trashed: trashed.map((row) => row.id) };
  });

export const voucherCampaignProcedures = { list, get, create, update, remove };
