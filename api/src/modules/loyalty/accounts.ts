import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { audit } from '#/db/core-functions.ts';
import { loyaltyAccounts, loyaltyEntries, loyaltyTierLogs } from '#/db/schema/loyalty.ts';
import { LOYALTY_EVENTS } from '#/loyalty-manifest.ts';
import { reads, readsCore, writes } from '#/orpc.ts';
import { columnsOf, CountedCursorPage, CursorPage, found, Id } from '#/modules/shared.ts';
import { accountConditions, searchCondition } from './accountList.ts';
import { accountColumns, accountFor, ownerAccount } from './accounts.service.ts';
import { accountBalances, withBalances } from './balances.ts';
import { publishAbout, viaMember } from './events.ts';
import { applyScoreChange, entryColumns } from './ledger.ts';
import { requalifyEarners } from './qualify/run.ts';
import {
  AccountDetail,
  AccountFilters,
  AccountRow,
  Adjust,
  Entry,
  Owner,
  TierLog,
} from './schemas.ts';
import { setAccountTier } from './tiers.ts';
import { walletFor } from './wallets.service.ts';

const view = permission('loyalty.view');

const Limit = z.int().min(1).max(100).default(30);

/** Newest first, by cursor; core matches a search against owners first. */
const list = readsCore(view)
  .route({
    summary: 'List loyalty accounts, newest first, searched by number or owner, filtered and paged',
  })
  .input(AccountFilters.extend({ cursor: Id.optional(), limit: Limit }))
  .output(CountedCursorPage(AccountRow))
  .handler(async ({ input: { cursor, limit, ...filters }, context: { member, inOrg } }) => {
    const search = await searchCondition(member, filters);

    return inOrg(async (tx) => {
      const where = accountConditions(member, filters, search);

      const after = cursor
        ? sql`(${loyaltyAccounts.createdAt}, ${loyaltyAccounts.id}) < (select created_at, id from ${loyaltyAccounts} where id = ${cursor})`
        : undefined;

      const rows = await tx
        .select(accountColumns)
        .from(loyaltyAccounts)
        .where(and(where, after))
        .orderBy(desc(loyaltyAccounts.createdAt), desc(loyaltyAccounts.id))
        .limit(limit + 1);

      const items = rows.slice(0, limit);

      const balances = await accountBalances(
        tx,
        items.map(({ id }) => id),
      );

      const [total] = await tx.select({ total: count() }).from(loyaltyAccounts).where(where);

      return {
        items: items.map((account) => ({
          ...account,
          balances: balances.filter((balance) => balance.accountId === account.id),
        })),
        nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null,
        totalCount: total?.total ?? 0,
      };
    });
  });

const get = reads(view)
  .route({ summary: 'Get one loyalty account by its id, with its balance in each wallet' })
  .input(z.object({ id: Id }))
  .output(AccountDetail)
  .handler(async ({ input, context: { tx } }) => withBalances(tx, await accountFor(tx, input.id)));

/**
 * The owner's account with its balances; null until anything was written for them. Selling
 * screens show it to whoever takes the payment.
 */
const ofOwner = reads(view, permission('deal.manage'), permission('pos_order.change_payments'))
  .route({
    summary: "Get a customer's, company's or team member's account with balances, or null if none",
  })
  .input(Owner)
  .output(AccountDetail.nullable())
  .handler(async ({ input, context: { tx } }) => {
    const account = await ownerAccount(tx, input);

    return account ? withBalances(tx, account) : null;
  });

/** The account's ledger, newest first; one wallet's when given. */
const entries = reads(view)
  .route({
    summary: "List an account's points ledger, newest first, paged, optionally for one wallet",
  })
  .input(z.object({ accountId: Id, walletId: Id.optional(), cursor: Id.optional(), limit: Limit }))
  .output(CursorPage(Entry))
  .handler(async ({ input, context: { tx } }) => {
    const after = input.cursor
      ? sql`(${loyaltyEntries.createdAt}, ${loyaltyEntries.id}) < (select created_at, id from ${loyaltyEntries} where id = ${input.cursor})`
      : undefined;

    const rows = await tx
      .select(entryColumns)
      .from(loyaltyEntries)
      .where(
        and(
          eq(loyaltyEntries.accountId, input.accountId),
          input.walletId ? eq(loyaltyEntries.walletId, input.walletId) : undefined,
          after,
        ),
      )
      .orderBy(desc(loyaltyEntries.createdAt), desc(loyaltyEntries.id))
      .limit(input.limit + 1);

    const items = rows.slice(0, input.limit);

    return { items, nextCursor: rows.length > input.limit ? (items.at(-1)?.id ?? null) : null };
  });

/** What one record (a deal, a POS order) moved, across owners, oldest first. */
const ofTarget = reads(view)
  .route({
    summary: 'List the points one deal or POS order moved, across owners, oldest first, up to 500',
  })
  .input(z.object({ targetType: z.string().trim().min(1).max(64), targetId: Id }))
  .output(z.array(Entry))
  .handler(({ input, context: { tx } }) =>
    tx
      .select(entryColumns)
      .from(loyaltyEntries)
      .where(
        and(
          eq(loyaltyEntries.targetType, input.targetType),
          eq(loyaltyEntries.targetId, input.targetId),
        ),
      )
      .orderBy(loyaltyEntries.createdAt)
      .limit(500),
  );

/** One account's tier changes, or those one record made, newest first. */
const tierLogs = reads(view)
  .route({
    summary: "List an account's tier changes, or those one record made, newest first, per wallet",
  })
  .input(
    z
      .object({
        accountId: Id.optional(),
        targetId: Id.optional(),
        walletId: Id.optional(),
        limit: z.int().min(1).max(100).default(50),
      })
      .refine(
        (input) => input.accountId ?? input.targetId,
        'Tier logs need an account or a record',
      ),
  )
  .output(z.array(TierLog))
  .handler(({ input, context: { tx } }) =>
    tx
      .select(columnsOf(loyaltyTierLogs))
      .from(loyaltyTierLogs)
      .where(
        and(
          input.accountId ? eq(loyaltyTierLogs.accountId, input.accountId) : undefined,
          input.targetId ? eq(loyaltyTierLogs.targetId, input.targetId) : undefined,
          input.walletId ? eq(loyaltyTierLogs.walletId, input.walletId) : undefined,
        ),
      )
      .orderBy(desc(loyaltyTierLogs.createdAt))
      .limit(input.limit),
  );

const freezeAccount = permission('loyalty_account.freeze');

/** A frozen account keeps its balances; its wallets decide whether it may still earn. */
const freeze = writes(freezeAccount)
  .route({ summary: 'Freeze a loyalty account with a reason; its balances stay' })
  .input(
    z.object({
      id: Id,
      reason: z.string().trim().min(1, 'A reason is required to freeze an account').max(500),
    }),
  )
  .output(AccountDetail)
  .handler(({ input, context: { tx, member } }) => setFrozen(tx, member, input.id, input.reason));

const unfreeze = writes(freezeAccount)
  .route({ summary: 'Unfreeze a frozen loyalty account so it is active again' })
  .input(z.object({ id: Id }))
  .output(AccountDetail)
  .handler(({ input, context: { tx, member } }) => setFrozen(tx, member, input.id, null));

const setFrozen = async (
  tx: Parameters<typeof accountFor>[0],
  { userId, agentKeyId }: PluginMember,
  id: string,
  reason: string | null,
) => {
  const previous = await accountFor(tx, id);

  if (previous.status === 'closed') {
    throw new ORPCError('CONFLICT', { message: 'A closed loyalty account cannot change' });
  }

  const account = found('loyalty account')(
    await tx
      .update(loyaltyAccounts)
      .set(
        reason
          ? { status: 'frozen', frozenAt: new Date(), frozenBy: userId, frozenReason: reason }
          : { status: 'active', frozenAt: null, frozenBy: null, frozenReason: null },
      )
      .where(eq(loyaltyAccounts.id, id))
      .returning(accountColumns),
  );

  await publishAbout(tx, account, {
    type: reason ? LOYALTY_EVENTS.accountFrozen : LOYALTY_EVENTS.accountUnfrozen,
    summary: reason
      ? `froze loyalty account ${account.number}: ${reason}`
      : `unfroze loyalty account ${account.number}`,
    actorUserId: userId,
    agentKeyId,
    payload: { accountId: account.id, number: account.number, reason },
  });
  await audit(tx, userId, {
    action: reason ? 'loyalty_account.frozen' : 'loyalty_account.unfrozen',
    targetType: 'loyalty_account',
    targetId: account.id,
    label: account.number,
    changes: { reason },
  });

  return withBalances(tx, account);
};

/** A member sets a tier by hand; last write wins. */
const setTier = writes(permission('loyalty_account.set_tier'))
  .route({ summary: "Set an account's tier in one wallet by hand, or clear it with null" })
  .input(z.object({ id: Id, walletId: Id, tier: z.string().max(64).nullable() }))
  .output(AccountDetail)
  .handler(async ({ input, context: { tx, member } }) => {
    const account = await accountFor(tx, input.id);
    const wallet = await walletFor(tx, input.walletId);

    if (wallet.ownerType !== account.ownerType) {
      throw new ORPCError('BAD_REQUEST', {
        message: `${wallet.name} is not a ${account.ownerType} wallet`,
      });
    }

    await setAccountTier(tx, member.orgId, {
      account,
      wallet,
      tier: input.tier,
      via: viaMember(member),
    });

    return withBalances(tx, account);
  });

/** Points in or out by hand, with why; taking more than the balance holds is refused. */
const adjust = writes(permission('loyalty_account.adjust'))
  .route({
    summary: "Add or take points on an owner's wallet by hand, with a reason; can't go below zero",
  })
  .input(Adjust)
  .output(AccountDetail)
  .handler(async ({ input, context: { tx, member, afterCommit } }) => {
    const owner = { ownerType: input.ownerType, ownerId: input.ownerId };
    const via = viaMember(member);

    const { account } = await applyScoreChange(tx, member.orgId, {
      walletId: input.walletId,
      owner,
      action: input.points > 0 ? 'add' : 'subtract',
      points: input.points,
      description: input.description,
      via,
    });

    if (input.points > 0) {
      afterCommit(() =>
        requalifyEarners(member.orgId, { walletId: input.walletId, owners: [owner], via }),
      );
    }

    return withBalances(tx, account);
  });

export const loyaltyAccountProcedures = {
  list,
  get,
  ofOwner,
  entries,
  ofTarget,
  tierLogs,
  freeze,
  unfreeze,
  setTier,
  adjust,
};
