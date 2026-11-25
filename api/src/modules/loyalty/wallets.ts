import { ORPCError } from '@orpc/server';
import { asc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { audit } from '#/db/core-functions.ts';
import { loyaltyBalances, loyaltyWallets } from '#/db/schema/loyalty.ts';
import { reads, writes } from '#/orpc.ts';
import { found, Id } from '#/modules/shared.ts';
import {
  previewTiers,
  TierPreview,
  TierPreviewInput,
  TierProgress,
  tierProgress,
} from './qualify/preview.ts';
import { queueRecalculation } from './qualify/run.ts';
import { assertNoTierRules, requalifies } from './qualify/settings.ts';
import { CreateWallet, UpdateWallet, Wallet } from './schemas.ts';
import { periodPreview, PeriodPreview, PreviewInput, runStatus, RunStatus } from './status.ts';
import { retimeLots, walletColumns, walletFor, walletValues } from './wallets.service.ts';

const view = permission('loyalty.view');
const manage = permission('loyalty_wallet.manage');

const one = found('loyalty wallet');

const ListedWallet = Wallet.extend({ accounts: z.number() });

/** Every wallet, archived ones last, with how many accounts hold a balance in it. */
const list = reads(view, manage)
  .route({
    summary: 'List loyalty wallets, archived last, each with how many accounts hold a balance',
  })
  .input(z.object({ archived: z.boolean().optional() }).default({}))
  .output(z.array(ListedWallet))
  .handler(({ input, context: { tx } }) =>
    tx
      .select({
        ...walletColumns,
        // `$count` keeps the wallet's own id named: in a select from one table, drizzle writes a
        // column of a raw subquery bare, and "id" there would be the balance's.
        accounts: tx.$count(loyaltyBalances, eq(loyaltyBalances.walletId, loyaltyWallets.id)),
      })
      .from(loyaltyWallets)
      .where(
        input.archived === undefined
          ? undefined
          : input.archived
            ? isNotNull(loyaltyWallets.archivedAt)
            : isNull(loyaltyWallets.archivedAt),
      )
      .orderBy(sql`${loyaltyWallets.archivedAt} is not null`, asc(loyaltyWallets.createdAt)),
  );

const get = reads(view, manage)
  .route({ summary: 'Get one loyalty wallet with its tiers, earn rate, expiry and spend rules' })
  .input(z.object({ id: Id }))
  .output(Wallet)
  .handler(({ input, context: { tx } }) => walletFor(tx, input.id));

const create = writes(manage)
  .route({
    summary: 'Create a points wallet for customers, companies or team members, with its tiers',
  })
  .input(CreateWallet)
  .output(Wallet)
  .handler(async ({ input, context: { tx, member } }) => {
    const wallet = one(
      await tx
        .insert(loyaltyWallets)
        .values({
          ...walletValues(input, input.ownerType),
          ownerType: input.ownerType,
          orgId: member.orgId,
          createdBy: member.userId,
        })
        .returning(walletColumns),
    );

    await audit(tx, member.userId, {
      action: 'loyalty_wallet.created',
      targetType: 'loyalty_wallet',
      targetId: wallet.id,
      label: wallet.name,
    });

    // Owners may have bought before the wallet existed.
    if (requalifies(undefined, wallet)) {
      await queueRecalculation(tx, member.orgId, wallet.id, member.userId);
    }

    return wallet;
  });

const update = writes(manage)
  .route({
    summary: "Change a wallet's settings; tier changes requalify its owners in the background",
  })
  .input(UpdateWallet)
  .output(Wallet)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    const previous = await walletFor(tx, id);

    if (fields.tierMeasure) await assertNoTierRules(tx, id);

    const wallet = one(
      await tx
        .update(loyaltyWallets)
        .set(walletValues(fields, previous.ownerType, previous))
        .where(eq(loyaltyWallets.id, id))
        .returning(walletColumns),
    );

    if ((previous.expiryMode === 'rolling') !== (wallet.expiryMode === 'rolling')) {
      await retimeLots(tx, wallet);
    }

    if (requalifies(previous, wallet)) {
      await queueRecalculation(tx, member.orgId, wallet.id, member.userId);
    }

    await audit(tx, member.userId, {
      action: 'loyalty_wallet.changed',
      targetType: 'loyalty_wallet',
      targetId: id,
      label: wallet.name,
    });

    return wallet;
  });

/** Wallets are never deleted: the ledger keeps pointing at them. Archived, they take no writes. */
const setArchived = (archived: boolean) =>
  writes(manage)
    .route({
      summary: archived
        ? 'Archive a wallet so it takes no more points; its ledger stays'
        : 'Restore an archived wallet so it takes points again',
    })
    .input(z.object({ id: Id }))
    .output(Wallet)
    .handler(async ({ input, context: { tx, member } }) => {
      const wallet = one(
        await tx
          .update(loyaltyWallets)
          .set({ archivedAt: archived ? new Date() : null })
          .where(eq(loyaltyWallets.id, input.id))
          .returning(walletColumns),
      );

      await audit(tx, member.userId, {
        action: archived ? 'loyalty_wallet.archived' : 'loyalty_wallet.restored',
        targetType: 'loyalty_wallet',
        targetId: wallet.id,
        label: wallet.name,
      });

      // Sales while it was archived left its tiers alone.
      if (requalifies(undefined, wallet)) {
        await queueRecalculation(tx, member.orgId, wallet.id, member.userId);
      }

      return wallet;
    });

/** What a wallet's time settings, saved or not, mean in dates, and what its next reset does. */
const preview = reads(view, manage)
  .route({
    summary: "Preview a wallet's reset, expiry and pending dates under time settings, saved or not",
  })
  .input(PreviewInput)
  .output(PeriodPreview)
  .handler(({ input, context: { tx, member } }) => periodPreview(tx, member.orgId, input));

/** When the next period run is, what it will do, and how the last ones went. */
const runs = reads(view, manage)
  .route({
    summary: 'Get when the next points release, expiry and reset run is and how the last ones went',
  })
  .output(RunStatus)
  .handler(({ context: { tx } }) => runStatus(tx));

/** How many owners each tier would hold now under tier settings, saved or not, and the window's dates. */
const previewTiersOf = reads(view, manage)
  .route({
    summary: 'Preview how many owners each tier would hold under tier settings, saved or not',
  })
  .input(TierPreviewInput)
  .output(TierPreview)
  .handler(({ input, context: { tx } }) => previewTiers(tx, input));

/** Requalifies every owner of the wallet now, in the background, a batch at a time. */
const recalculateTiers = writes(manage)
  .route({ summary: "Requalify every owner's tier in a wallet now, in the background" })
  .input(z.object({ id: Id }))
  .output(z.object({ queued: z.literal(true) }))
  .handler(async ({ input, context: { tx, member } }) => {
    const wallet = await walletFor(tx, input.id);

    if (!requalifies(undefined, wallet)) {
      throw new ORPCError('BAD_REQUEST', {
        message: `${wallet.name}’s tiers don’t follow purchases`,
      });
    }

    await queueRecalculation(tx, member.orgId, wallet.id, member.userId);
    await audit(tx, member.userId, {
      action: 'loyalty_wallet.tiers_recalculated',
      targetType: 'loyalty_wallet',
      targetId: wallet.id,
      label: wallet.name,
    });

    return { queued: true as const };
  });

/** Where an account stands in each wallet whose tiers follow purchases: its measure and the next tier. */
const tierProgressOf = reads(view)
  .route({
    summary: "Get an account's progress to the next tier in wallets whose tiers follow purchases",
  })
  .input(z.object({ accountId: Id }))
  .output(TierProgress)
  .handler(({ input, context: { tx } }) => tierProgress(tx, input.accountId));

export const loyaltyWalletProcedures = {
  list,
  get,
  create,
  update,
  archive: setArchived(true),
  restore: setArchived(false),
  preview,
  runs,
  previewTiers: previewTiersOf,
  recalculateTiers,
  tierProgress: tierProgressOf,
};
