import { asc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { audit } from '#/db/core-functions.ts';
import { loyaltyBalances, loyaltyWallets } from '#/db/schema/loyalty.ts';
import { reads, writes } from '#/orpc.ts';
import { found, Id } from '#/modules/shared.ts';
import { CreateWallet, UpdateWallet, Wallet } from './schemas.ts';
import { periodPreview, PeriodPreview, PreviewInput, runStatus, RunStatus } from './status.ts';
import { retimeLots, walletColumns, walletFor, walletValues } from './wallets.service.ts';

const view = permission('loyalty.view');
const manage = permission('loyalty_wallet.manage');

const one = found('loyalty wallet');

const ListedWallet = Wallet.extend({ accounts: z.number() });

/** Every wallet, archived ones last, with how many accounts hold a balance in it. */
const list = reads(view, manage)
  .input(z.object({ archived: z.boolean().optional() }).default({}))
  .output(z.array(ListedWallet))
  .handler(({ input, context: { tx } }) =>
    tx
      .select({
        ...walletColumns,
        accounts: sql<number>`(select count(*)::int from ${loyaltyBalances} where ${loyaltyBalances.walletId} = ${loyaltyWallets.id})`,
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
  .input(z.object({ id: Id }))
  .output(Wallet)
  .handler(({ input, context: { tx } }) => walletFor(tx, input.id));

const create = writes(manage)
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

    return wallet;
  });

const update = writes(manage)
  .input(UpdateWallet)
  .output(Wallet)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    const previous = await walletFor(tx, id);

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

      return wallet;
    });

/** What a wallet's time settings, saved or not, mean in dates, and what its next reset does. */
const preview = reads(view, manage)
  .input(PreviewInput)
  .output(PeriodPreview)
  .handler(({ input, context: { tx, member } }) => periodPreview(tx, member.orgId, input));

/** When the next period run is, what it will do, and how the last ones went. */
const runs = reads(view, manage)
  .output(RunStatus)
  .handler(({ context: { tx } }) => runStatus(tx));

export const loyaltyWalletProcedures = {
  list,
  get,
  create,
  update,
  archive: setArchived(true),
  restore: setArchived(false),
  preview,
  runs,
};
