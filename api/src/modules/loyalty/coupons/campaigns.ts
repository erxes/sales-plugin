import { escapeLike } from '@erxes/plugin-sdk/filter';
import { ORPCError } from '@orpc/server';
import { and, desc, eq, ilike, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { audit } from '#/db/core-functions.ts';
import { couponCampaigns, coupons } from '#/db/schema/coupons.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import { columnsOf, CursorPage, found, Id, Ids } from '#/modules/shared.ts';
import { withOrg } from '#/db/client.ts';
import { liveProgram, salesPrograms, type Program } from '../programs.ts';
import { assertCodeRule } from './codes.ts';
import {
  CampaignFilters,
  type CampaignInput,
  CampaignInput as CampaignFields,
  CampaignRow,
  CampaignUpdate,
} from './schemas.ts';

const view = permission('coupon.view');
const manage = permission('coupon.manage');
const columns = columnsOf(couponCampaigns);
const one = found('coupon campaign');

/**
 * Refuses a campaign that can't run: its end before its start, codes that stop working before
 * it ends, a percent over 100, a part of the smallest unit, or a code rule that makes no codes.
 */
const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

const assertCampaign = (campaign: CampaignInput) => {
  if (campaign.startDate > campaign.endDate) {
    throw refuse('The end date must be after the start date');
  }

  if (campaign.finishDateOfUse && campaign.endDate > campaign.finishDateOfUse) {
    throw refuse('The finish date of use must be after the end date');
  }

  if (campaign.kind === 'percent' && campaign.value > 100) {
    throw refuse('A percent coupon takes at most 100%');
  }

  if (campaign.kind === 'amount' && !Number.isInteger(campaign.value)) {
    throw refuse('An amount is a whole number of the smallest unit');
  }

  const { minimumSpend, maximumSpend } = campaign.restrictions;

  if (minimumSpend !== null && maximumSpend !== null && minimumSpend > maximumSpend) {
    throw refuse('The minimum spend must be under the maximum spend');
  }

  if (campaign.buyScore !== null && !campaign.buyProgramId) {
    throw refuse('Choose the programme whose points buy a code');
  }

  assertCodeRule(campaign.codeRule);
};

/** Core's programmes for sales when the campaign sells codes for points; asks core only then. */
const programsFor = (orgId: string, buyProgramId: string | null | undefined) =>
  buyProgramId ? salesPrograms(orgId) : Promise.resolve([]);

/** The programme that sells codes is a live one core lists for sales. */
const assertBuyProgram = (programs: Program[], campaign: { buyProgramId: string | null }) => {
  if (campaign.buyProgramId) liveProgram(programs, campaign.buyProgramId);
};

/** Newest first; `nextCursor` is the id to pass for the next page. */
const list = reads(view)
  .route({ summary: 'List coupon campaigns, newest first, searched by title, by status, paged' })
  .input(
    CampaignFilters.extend({ cursor: Id.optional(), limit: z.int().min(1).max(100).default(30) }),
  )
  .output(CursorPage(CampaignRow))
  .handler(async ({ input: { cursor, limit, search, status }, context: { tx } }) => {
    const after = cursor
      ? sql`(${couponCampaigns.createdAt}, ${couponCampaigns.id}) < (select created_at, id from ${couponCampaigns} where id = ${cursor})`
      : undefined;

    const rows = await tx
      .select(columns)
      .from(couponCampaigns)
      .where(
        and(
          search ? ilike(couponCampaigns.title, `%${escapeLike(search)}%`) : undefined,
          status ? eq(couponCampaigns.status, status) : undefined,
          after,
        ),
      )
      .orderBy(desc(couponCampaigns.createdAt), desc(couponCampaigns.id))
      .limit(limit + 1);

    const items = rows.slice(0, limit);

    return { items, nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null };
  });

const get = reads(view)
  .route({ summary: 'Get one coupon campaign by its id' })
  .input(z.object({ id: Id }))
  .output(CampaignRow)
  .handler(async ({ input, context: { tx } }) =>
    one(await tx.select(columns).from(couponCampaigns).where(eq(couponCampaigns.id, input.id))),
  );

const create = callsCore(manage)
  .route({
    summary: 'Create a coupon campaign: percent or amount (smallest unit) off, dates, code rule',
  })
  .input(CampaignFields)
  .output(CampaignRow)
  .handler(async ({ input, context: { member, inOrg } }) => {
    assertCampaign(input);
    assertBuyProgram(await programsFor(member.orgId, input.buyProgramId), input);

    return inOrg(async (tx) => {
      const campaign = one(
        await tx
          .insert(couponCampaigns)
          .values({ ...input, orgId: member.orgId, createdBy: member.userId })
          .returning(columns),
      );

      await audit(tx, member.userId, {
        action: 'coupon_campaign.created',
        targetType: 'coupon_campaign',
        targetId: campaign.id,
        label: campaign.title,
      });

      return campaign;
    });
  });

/** Changes the fields sent; the campaign as it ends up must still run. */
const update = callsCore(manage)
  .route({ summary: 'Change only the fields sent on a coupon campaign' })
  .input(CampaignUpdate)
  .output(CampaignRow)
  .handler(async ({ input: { id, ...changes }, context: { member, inOrg } }) => {
    const [current] = await withOrg(member.orgId, (tx) =>
      tx
        .select({ buyProgramId: couponCampaigns.buyProgramId })
        .from(couponCampaigns)
        .where(eq(couponCampaigns.id, id)),
    );

    const programs = await programsFor(
      member.orgId,
      changes.buyProgramId === undefined ? current?.buyProgramId : changes.buyProgramId,
    );

    return inOrg(async (tx) => {
      const before = one(
        await tx
          .select(columns)
          .from(couponCampaigns)
          .where(eq(couponCampaigns.id, id))
          .for('update'),
      );

      assertCampaign({ ...before, ...changes });
      assertBuyProgram(programs, { ...before, ...changes });

      const campaign = one(
        await tx
          .update(couponCampaigns)
          .set({ ...changes, updatedBy: member.userId })
          .where(eq(couponCampaigns.id, id))
          .returning(columns),
      );

      await audit(tx, member.userId, {
        action: 'coupon_campaign.changed',
        targetType: 'coupon_campaign',
        targetId: id,
        label: campaign.title,
        changes,
      });

      return campaign;
    });
  });

/** Deletes campaigns that made no codes; one with codes goes to the trash, keeping its codes' history. */
const remove = writes(manage)
  .route({ summary: 'Delete coupon campaigns with no codes; move those with codes to the trash' })
  .input(z.object({ ids: Ids.min(1) }))
  .output(z.object({ removed: z.array(z.string()), trashed: z.array(z.string()) }))
  .handler(async ({ input, context: { tx, member } }) => {
    const withCodes = new Set(
      (
        await tx
          .selectDistinct({ campaignId: coupons.campaignId })
          .from(coupons)
          .where(inArray(coupons.campaignId, input.ids))
      ).map((row) => row.campaignId),
    );

    const trashIds = input.ids.filter((id) => withCodes.has(id));
    const removeIds = input.ids.filter((id) => !withCodes.has(id));

    const trashed = trashIds.length
      ? await tx
          .update(couponCampaigns)
          .set({ status: 'trash', updatedBy: member.userId })
          .where(inArray(couponCampaigns.id, trashIds))
          .returning({ id: couponCampaigns.id, title: couponCampaigns.title })
      : [];

    const removed = removeIds.length
      ? await tx
          .delete(couponCampaigns)
          .where(inArray(couponCampaigns.id, removeIds))
          .returning({ id: couponCampaigns.id, title: couponCampaigns.title })
      : [];

    const audited = [
      ...trashed.map((row) => ({ ...row, action: 'coupon_campaign.trashed' })),
      ...removed.map((row) => ({ ...row, action: 'coupon_campaign.removed' })),
    ];

    await Promise.all(
      audited.map((row) =>
        audit(tx, member.userId, {
          action: row.action,
          targetType: 'coupon_campaign',
          targetId: row.id,
          label: row.title,
        }),
      ),
    );

    return { removed: removed.map((row) => row.id), trashed: trashed.map((row) => row.id) };
  });

export const couponCampaignProcedures = { list, get, create, update, remove };
