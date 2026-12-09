import type { PluginMember } from '@erxes/plugin-sdk';
import { escapeLike } from '@erxes/plugin-sdk/filter';
import { ORPCError } from '@orpc/server';
import { and, eq, ilike, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { audit } from '#/db/core-functions.ts';
import { loyaltySalePoints } from '#/db/schema/loyalty.ts';
import { loyaltyDealRules, loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
import { callsCore, readsCore } from '#/orpc.ts';
import { CursorPage, Id } from '#/modules/shared.ts';
import { PointOwner } from '../schemas.ts';
import { liveProgram, salesPrograms } from '../programs.ts';
import {
  campaignColumns,
  campaignFor,
  campaignOut,
  earningPlaces,
  withProgram,
} from './campaigns.service.ts';
import { type EarnRequest, prepareEarn, previewEarn } from './earn.ts';
import { selling, Target } from './recordPoints.ts';
import { pointsRuleValues, replaceRules } from './rulePlaces.ts';
import { normalizeEarnTable, previewEarnTable } from './earnTable.ts';
import {
  CampaignFilters,
  CampaignInput,
  CampaignRow,
  CampaignUpdate,
  EarnTableInput,
  Purchase,
  Skip,
} from './schemas.ts';

// Score campaigns: how purchases earn points into one of core's programmes. The programme is read
// from core (its name, point value and tiers), so these procedures ask core first.

const view = permission('loyalty.view');
const manage = permission('loyalty_campaign.manage');

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/** In the order members set, newest first within one; archived ones only when asked. */
const list = readsCore(view)
  .route({
    summary: 'List points campaigns in their set order, newest first within it, by title, paged',
  })
  .input(
    CampaignFilters.extend({ cursor: Id.optional(), limit: z.int().min(1).max(100).default(50) }),
  )
  .output(CursorPage(CampaignRow))
  .handler(async ({ input: { cursor, limit, search, status, programId }, context }) => {
    const programs = await salesPrograms(context.member.orgId);
    const c = loyaltyScoreCampaigns;

    const after = cursor
      ? sql`(${c.order} > (select "order" from ${c} where id = ${cursor})
          or (${c.order} = (select "order" from ${c} where id = ${cursor})
            and (${c.createdAt}, ${c.id}) < (select created_at, id from ${c} where id = ${cursor})))`
      : undefined;

    return context.inOrg(async (tx) => {
      const rows = await tx
        .select(campaignColumns)
        .from(c)
        .where(
          and(
            search ? ilike(c.title, `%${escapeLike(search)}%`) : undefined,
            status ? eq(c.status, status) : ne(c.status, 'archived'),
            programId ? eq(c.programId, programId) : undefined,
            after,
          ),
        )
        .orderBy(c.order, sql`${c.createdAt} desc`, sql`${c.id} desc`)
        .limit(limit + 1);

      const page = rows.slice(0, limit);

      const places = await earningPlaces(
        tx,
        page.map((campaign) => campaign.id),
      );

      const items = page.map((campaign) =>
        withProgram(programs)({ ...campaign, ...places(campaign.id) }),
      );

      return { items, nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null };
    });
  });

const get = readsCore(view)
  .route({
    summary: 'Get one points campaign with its earn table, deal rules and the POS that earn it',
  })
  .input(z.object({ id: Id }))
  .output(CampaignRow)
  .handler(async ({ input, context }) => {
    const programs = await salesPrograms(context.member.orgId);

    return context.inOrg((tx) => campaignOut(tx, input.id, programs));
  });

type CampaignInput = z.infer<typeof CampaignInput>;

const valuesOf = ({ dealRules: _rules, ...input }: CampaignInput) => ({
  ...input,
  earnTable: normalizeEarnTable(input.earnTable),
});

/** The campaign's deal rules become these. */
const saveRules = (tx: Tx, member: PluginMember, id: string, input: CampaignInput) =>
  replaceRules(
    tx,
    member,
    eq(loyaltyDealRules.campaignId, id),
    input.dealRules.map((rule) => pointsRuleValues(id, rule)),
  );

/** Some record stands, or stood, at points under the campaign in core. */
const usedCampaign = async (tx: Tx, id: string) => {
  const [earned] = await tx
    .select({ id: loyaltySalePoints.id })
    .from(loyaltySalePoints)
    .where(and(eq(loyaltySalePoints.kind, 'earn'), eq(loyaltySalePoints.ref, id)))
    .limit(1);

  return Boolean(earned);
};

const create = callsCore(manage)
  .route({
    summary:
      "Create a points campaign on a live programme of core's, with its earn table and rules",
  })
  .input(CampaignInput)
  .output(CampaignRow)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const programs = await salesPrograms(member.orgId);

    liveProgram(programs, input.programId);

    return inOrg(async (tx) => {
      const [created] = await tx
        .insert(loyaltyScoreCampaigns)
        .values({ ...valuesOf(input), orgId: member.orgId, createdBy: member.userId })
        .returning({ id: loyaltyScoreCampaigns.id });

      if (!created) throw new Error('The score campaign was not saved');

      await saveRules(tx, member, created.id, input);

      await audit(tx, member.userId, {
        action: 'loyalty_campaign.created',
        targetType: 'loyalty_campaign',
        targetId: created.id,
        label: input.title,
      });

      return campaignOut(tx, created.id, programs);
    });
  });

/**
 * A campaign that has moved points stays with its programme. Its programme must still be one core lists
 * for sales: a campaign whose programme is gone, or no longer shared, saves once it names another.
 */
const update = callsCore(manage)
  .route({
    summary:
      'Change a points campaign and its deal rules; after it moved points its programme stays',
  })
  .input(CampaignUpdate)
  .output(CampaignRow)
  .handler(async ({ input: { id, ...input }, context: { member, inOrg } }) => {
    const programs = await salesPrograms(member.orgId);

    liveProgram(programs, input.programId);

    return inOrg(async (tx) => {
      const before = await campaignFor(tx, id);

      if (input.programId !== before.programId && (await usedCampaign(tx, id))) {
        throw refuse('A campaign that has moved points cannot move to another programme');
      }

      await tx
        .update(loyaltyScoreCampaigns)
        .set({ ...valuesOf(input), updatedBy: member.userId })
        .where(eq(loyaltyScoreCampaigns.id, id));

      await saveRules(tx, member, id, input);

      await audit(tx, member.userId, {
        action: 'loyalty_campaign.changed',
        targetType: 'loyalty_campaign',
        targetId: id,
        label: input.title,
        changes: { before: before.status, after: input.status },
      });

      return campaignOut(tx, id, programs);
    });
  });

/** Campaigns are archived, never deleted: what records settled under them keeps naming them. */
const archive = callsCore(manage)
  .route({ summary: 'Archive a points campaign; what records earned under it stays' })
  .input(z.object({ id: Id }))
  .output(CampaignRow)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const programs = await salesPrograms(member.orgId);

    return inOrg(async (tx) => {
      const campaign = await campaignFor(tx, input.id);

      await tx
        .update(loyaltyScoreCampaigns)
        .set({ status: 'archived', updatedBy: member.userId })
        .where(eq(loyaltyScoreCampaigns.id, input.id));

      await audit(tx, member.userId, {
        action: 'loyalty_campaign.archived',
        targetType: 'loyalty_campaign',
        targetId: campaign.id,
        label: campaign.title,
      });

      return campaignOut(tx, input.id, programs);
    });
  });

const TierPreview = z.object({
  tierKey: z.string().nullable(),
  tierName: z.string().nullable(),
  total: z.number(),
  breakdown: z.array(
    z.object({ rowKey: z.string(), name: z.string(), points: z.number(), calc: z.unknown() }),
  ),
});

/** What the table being edited gives a plain purchase of `amount`, per tier of the programme. */
const tablePreview = readsCore(view, manage)
  .route({
    summary: 'Preview the points an unsaved earn table gives an amount (smallest unit), per tier',
  })
  .input(
    z.object({
      programId: Id,
      moneyPerPoint: z.int().min(1).max(1e12).nullish(),
      table: EarnTableInput,
      amount: z.number().min(0).max(1e13),
    }),
  )
  .output(z.array(TierPreview))
  .handler(async ({ input, context: { member } }) => {
    const program = liveProgram(await salesPrograms(member.orgId), input.programId);

    return previewEarnTable(input.table, input.amount, {
      moneyPerPoint: input.moneyPerPoint ?? program.pointValue,
      pointValue: program.pointValue,
      tiers: program.tiers,
    });
  });

/**
 * What a purchase would earn the owner under each campaign, written nowhere. A campaign that
 * can't earn for them (archived, its programme gone) says why instead of failing the others.
 */
const earnPreview = readsCore(...selling)
  .route({
    summary: 'Preview the points a purchase would earn an owner per campaign, saving nothing',
  })
  .input(
    PointOwner.extend({
      rules: z
        .array(z.object({ campaignId: Id, rowKeys: z.array(z.string()).max(50).nullish() }))
        .min(1)
        .max(20),
      purchase: Purchase,
      target: Target.nullish(),
    }),
  )
  .output(
    z.array(
      z.object({
        campaignId: z.string(),
        points: z.number(),
        skips: z.array(Skip),
        error: z.string().nullable(),
      }),
    ),
  )
  .handler(async ({ input, context: { member } }) => {
    const programs = await salesPrograms(member.orgId);

    return Promise.all(
      input.rules.map(async ({ campaignId, rowKeys }) => {
        const request: EarnRequest = {
          campaignId,
          owner: { ownerType: input.ownerType, ownerId: input.ownerId },
          purchase: input.purchase,
          rowKeys,
          target: input.target ?? null,
        };

        try {
          const prepared = await prepareEarn(member.orgId, request, programs);
          const { points, skips } = await previewEarn(member.orgId, request, prepared);

          return { campaignId, points, skips, error: null };
        } catch (error) {
          if (!(error instanceof ORPCError) || error.status >= 500) throw error;

          return { campaignId, points: 0, skips: [], error: error.message };
        }
      }),
    );
  });

export const scoreCampaignProcedures = {
  list,
  get,
  create,
  update,
  archive,
  tablePreview,
  earnPreview,
};
