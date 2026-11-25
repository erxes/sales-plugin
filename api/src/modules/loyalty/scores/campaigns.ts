import type { PluginMember } from '@erxes/plugin-sdk';
import { escapeLike } from '@erxes/plugin-sdk/filter';
import { ORPCError } from '@orpc/server';
import { and, eq, ilike, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { audit } from '#/db/core-functions.ts';
import { loyaltyEntries, loyaltyWallets } from '#/db/schema/loyalty.ts';
import { loyaltyDealRules, loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
import { reads, readsCore, writes } from '#/orpc.ts';
import { CursorPage, Id } from '#/modules/shared.ts';
import { Owner } from '../schemas.ts';
import { activeWallet, walletFor } from '../wallets.service.ts';
import { campaignColumns, campaignFor, campaignOut, earningPlaces } from './campaigns.service.ts';
import { prepareEarn, previewEarn } from './earn.ts';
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

const view = permission('loyalty.view');
const manage = permission('loyalty_campaign.manage');

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/** In the order members set, newest first within one; archived ones only when asked. */
const list = reads(view)
  .route({
    summary: 'List points campaigns in their set order, newest first within it, by title, paged',
  })
  .input(
    CampaignFilters.extend({ cursor: Id.optional(), limit: z.int().min(1).max(100).default(50) }),
  )
  .output(CursorPage(CampaignRow))
  .handler(async ({ input: { cursor, limit, search, status, walletId }, context: { tx } }) => {
    const c = loyaltyScoreCampaigns;

    const after = cursor
      ? sql`(${c.order} > (select "order" from ${c} where id = ${cursor})
          or (${c.order} = (select "order" from ${c} where id = ${cursor})
            and (${c.createdAt}, ${c.id}) < (select created_at, id from ${c} where id = ${cursor})))`
      : undefined;

    const rows = await tx
      .select(campaignColumns)
      .from(c)
      .innerJoin(loyaltyWallets, eq(loyaltyWallets.id, c.walletId))
      .where(
        and(
          search ? ilike(c.title, `%${escapeLike(search)}%`) : undefined,
          status ? eq(c.status, status) : ne(c.status, 'archived'),
          walletId ? eq(c.walletId, walletId) : undefined,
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

    const items = page.map((campaign) => ({ ...campaign, ...places(campaign.id) }));

    return { items, nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null };
  });

const get = reads(view)
  .route({
    summary: 'Get one points campaign with its earn table, deal rules and the POS that earn it',
  })
  .input(z.object({ id: Id }))
  .output(CampaignRow)
  .handler(({ input, context: { tx } }) => campaignOut(tx, input.id));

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

const usedCampaign = async (tx: Tx, id: string) => {
  const [entry] = await tx
    .select({ id: loyaltyEntries.id })
    .from(loyaltyEntries)
    .where(eq(loyaltyEntries.campaignId, id))
    .limit(1);

  return Boolean(entry);
};

const create = writes(manage)
  .route({
    summary: 'Create a points campaign on a live wallet, with its earn table and deal rules',
  })
  .input(CampaignInput)
  .output(CampaignRow)
  .handler(async ({ input, context: { tx, member } }) => {
    await activeWallet(tx, input.walletId);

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

    return campaignOut(tx, created.id);
  });

/** A campaign that has moved points stays with its wallet; an archived wallet's stay editable. */
const update = writes(manage)
  .route({
    summary: 'Change a points campaign and its deal rules; after it moved points its wallet stays',
  })
  .input(CampaignUpdate)
  .output(CampaignRow)
  .handler(async ({ input: { id, ...input }, context: { tx, member } }) => {
    const before = await campaignFor(tx, id);

    if (input.walletId !== before.walletId) {
      if (await usedCampaign(tx, id)) {
        throw refuse('A campaign that has moved points cannot move to another wallet');
      }

      await activeWallet(tx, input.walletId);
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

    return campaignOut(tx, id);
  });

/** Campaigns are archived, never deleted: entries keep naming them. */
const archive = writes(manage)
  .route({ summary: 'Archive a points campaign; the ledger keeps naming it' })
  .input(z.object({ id: Id }))
  .output(CampaignRow)
  .handler(async ({ input, context: { tx, member } }) => {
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

    return campaignOut(tx, input.id);
  });

const TierPreview = z.object({
  tierKey: z.string().nullable(),
  tierName: z.string().nullable(),
  total: z.number(),
  breakdown: z.array(
    z.object({ rowKey: z.string(), name: z.string(), points: z.number(), calc: z.unknown() }),
  ),
});

/** What the table being edited gives a plain purchase of `amount`, per tier of the wallet. */
const tablePreview = reads(view, manage)
  .route({
    summary: 'Preview the points an unsaved earn table gives an amount (smallest unit), per tier',
  })
  .input(z.object({ walletId: Id, table: EarnTableInput, amount: z.number().min(0).max(1e13) }))
  .output(z.array(TierPreview))
  .handler(async ({ input, context: { tx } }) => {
    const wallet = await walletFor(tx, input.walletId);

    return previewEarnTable(input.table, input.amount, {
      ...wallet,
      tiers: wallet.tiers.filter((tier) => !tier.deprecated),
    });
  });

/**
 * What a purchase would earn the owner under each campaign, written nowhere. A campaign that
 * can't earn for them (archived, another owner type) says why instead of failing the others.
 */
const earnPreview = readsCore(...selling)
  .route({
    summary: 'Preview the points a purchase would earn an owner per campaign, saving nothing',
  })
  .input(
    Owner.extend({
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
  .handler(({ input, context: { member, inOrg } }) =>
    Promise.all(
      input.rules.map(async ({ campaignId, rowKeys }) => {
        const request = {
          campaignId,
          owner: { ownerType: input.ownerType, ownerId: input.ownerId },
          purchase: input.purchase,
          rowKeys,
          target: input.target ?? null,
        };

        try {
          const prepared = await prepareEarn(member.orgId, request);
          const preview = await inOrg((tx) => previewEarn(tx, request, prepared));

          return { campaignId, ...preview, error: null };
        } catch (error) {
          if (!(error instanceof ORPCError) || error.status >= 500) throw error;

          return { campaignId, points: 0, skips: [], error: error.message };
        }
      }),
    ),
  );

export const scoreCampaignProcedures = {
  list,
  get,
  create,
  update,
  archive,
  tablePreview,
  earnPreview,
};
