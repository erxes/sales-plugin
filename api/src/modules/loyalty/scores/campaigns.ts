import { escapeLike } from '@erxes/plugin-sdk/filter';
import { ORPCError } from '@orpc/server';
import { and, eq, ilike, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { audit } from '#/db/core-functions.ts';
import { loyaltyEntries, loyaltyWallets } from '#/db/schema/loyalty.ts';
import { loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
import { reads, readsCore, writes } from '#/orpc.ts';
import { CursorPage, Id } from '#/modules/shared.ts';
import { Owner } from '../schemas.ts';
import { activeWallet, walletFor } from '../wallets.service.ts';
import { campaignColumns, campaignFor } from './campaigns.service.ts';
import { prepareEarn, previewEarn } from './earn.ts';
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
import { spendLimit } from './spend.ts';

const view = permission('loyalty.view');
const manage = permission('loyalty_campaign.manage');

/** Selling screens read what a customer may earn or spend. */
const selling = [view, permission('deal.manage'), permission('pos_order.change_payments')] as const;

const Target = z.object({ targetType: z.enum(['deal', 'pos_order']), targetId: Id });

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/** In the order members set, newest first within one; archived ones only when asked. */
const list = reads(view)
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

    const items = rows.slice(0, limit);

    return { items, nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null };
  });

const get = reads(view)
  .input(z.object({ id: Id }))
  .output(CampaignRow)
  .handler(({ input, context: { tx } }) => campaignFor(tx, input.id));

const valuesOf = (input: CampaignInput) => ({
  ...input,
  earnTable: normalizeEarnTable(input.earnTable),
});

type CampaignInput = z.infer<typeof CampaignInput>;

const usedCampaign = async (tx: Tx, id: string) => {
  const [entry] = await tx
    .select({ id: loyaltyEntries.id })
    .from(loyaltyEntries)
    .where(eq(loyaltyEntries.campaignId, id))
    .limit(1);

  return Boolean(entry);
};

const create = writes(manage)
  .input(CampaignInput)
  .output(CampaignRow)
  .handler(async ({ input, context: { tx, member } }) => {
    await activeWallet(tx, input.walletId);

    const [created] = await tx
      .insert(loyaltyScoreCampaigns)
      .values({ ...valuesOf(input), orgId: member.orgId, createdBy: member.userId })
      .returning({ id: loyaltyScoreCampaigns.id });

    if (!created) throw new Error('The score campaign was not saved');

    await audit(tx, member.userId, {
      action: 'loyalty_campaign.created',
      targetType: 'loyalty_campaign',
      targetId: created.id,
      label: input.title,
    });

    return campaignFor(tx, created.id);
  });

/** A campaign that has moved points stays with its wallet; an archived wallet's stay editable. */
const update = writes(manage)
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

    await audit(tx, member.userId, {
      action: 'loyalty_campaign.changed',
      targetType: 'loyalty_campaign',
      targetId: id,
      label: input.title,
      changes: { before: before.status, after: input.status },
    });

    return campaignFor(tx, id);
  });

/** Campaigns are archived, never deleted: entries keep naming them. */
const archive = writes(manage)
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

    return campaignFor(tx, input.id);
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

const SpendLimit = z.object({
  balance: z.number(),
  pointValue: z.number(),
  maxAmount: z.number(),
  step: z.number().nullable(),
  blocked: z.enum(['frozen', 'belowMin', 'empty']).nullable(),
});

/** The most a deal or POS order may pay with the campaign's points. */
const limit = reads(...selling)
  .input(
    Owner.extend({
      campaignId: Id,
      totalAmount: z.number().min(0).max(1e13),
      target: Target.nullish(),
    }),
  )
  .output(SpendLimit)
  .handler(({ input, context: { tx } }) =>
    spendLimit(tx, {
      campaignId: input.campaignId,
      owner: { ownerType: input.ownerType, ownerId: input.ownerId },
      totalAmount: input.totalAmount,
      target: input.target ?? null,
    }),
  );

export const scoreCampaignProcedures = {
  list,
  get,
  create,
  update,
  archive,
  tablePreview,
  earnPreview,
  spendLimit: limit,
};
