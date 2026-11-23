import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq, TransactionRollbackError } from 'drizzle-orm';
import type { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { pipelines } from '#/db/schema/pipelines.ts';
import { pricingPlans } from '#/db/schema/pricing.ts';
import { posFor } from '#/modules/pos/pos.service.ts';
import { found } from '#/modules/shared.ts';
import { holdsAt, loadPlans, openOn, type PricingQuery, savedPlace } from './check.ts';
import { loadBasePlans } from './discounts.ts';
import { planValues } from './plans.service.ts';
import type { PreviewInput } from './schemas.ts';

// The database side of trying a plan being edited: the draft is written in a transaction that
// is rolled back, and the plans each step of pricing the sale reads are loaded with it.

type Plan = typeof pricingPlans.$inferSelect;

type Input = z.infer<typeof PreviewInput>;

/** A sale without its plans' priority: what every step of pricing it shares. */
export type Sale = Omit<PricingQuery, 'prioritizeRule'>;

/** Runs `fn` in the organisation's transaction, then rolls it back: nothing it wrote is kept. */
const rolledBack = async <T>(orgId: string, fn: (tx: Tx) => Promise<T>): Promise<T> => {
  let result: { value: T } | undefined;

  await withOrg(orgId, async (tx) => {
    result = { value: await fn(tx) };
    tx.rollback();
  }).catch((error: unknown) => {
    if (!(error instanceof TransactionRollbackError)) throw error;
  });

  if (!result) throw new ORPCError('INTERNAL_SERVER_ERROR', { message: 'Nothing was priced' });

  return result.value;
};

/** The sale's place: a POS's branch and department, a pipeline's board, or what was picked. */
const placeOf = async (tx: Tx, where: Input['where']) => {
  const none = { boardId: null, pipelineId: null, stageId: null };

  switch (where.kind) {
    case 'pos': {
      const till = await posFor(tx, where.posId);

      return {
        ...none,
        kind: where.kind,
        branchId: till.branchId,
        departmentId: till.departmentId,
      };
    }

    case 'deal': {
      const pipeline = found('pipeline')(
        await tx
          .select({ boardId: pipelines.boardId })
          .from(pipelines)
          .where(eq(pipelines.id, where.pipelineId)),
      );

      return {
        kind: where.kind,
        boardId: pipeline.boardId,
        pipelineId: where.pipelineId,
        stageId: where.stageId ?? null,
        branchId: where.branchId ?? null,
        departmentId: where.departmentId ?? null,
      };
    }

    case 'anywhere':
      return {
        ...none,
        kind: where.kind,
        branchId: where.branchId ?? null,
        departmentId: where.departmentId ?? null,
      };
  }
};

export type Place = Awaited<ReturnType<typeof placeOf>>;

/** The draft in its saved plan's place, or as a new plan, and active, so the sale reads it. */
const writeDraft = async (tx: Tx, member: PluginMember, input: Input): Promise<Plan> => {
  const row = { ...(await planValues(tx, input.plan)), status: 'active' as const };

  if (input.planId) {
    return found('pricing plan')(
      await tx
        .update(pricingPlans)
        .set({ ...row, updatedBy: member.userId })
        .where(eq(pricingPlans.id, input.planId))
        .returning(),
    );
  }

  return found('pricing plan')(
    await tx
      .insert(pricingPlans)
      .values({ ...row, orgId: member.orgId, createdBy: member.userId })
      .returning(),
  );
};

/** With the draft saved: where the sale is, whether the draft is open there, and each step's plans. */
const loadSale = async (tx: Tx, member: PluginMember, input: Input, sale: Sale) => {
  const place = await placeOf(tx, input.where);
  const draft = await writeDraft(tx, member, input);
  const query = { ...sale, ...place };

  const [opens] = await tx
    .select({ dates: openOn(sale.date ?? new Date()), here: holdsAt(savedPlace, place) })
    .from(pricingPlans)
    .where(eq(pricingPlans.id, draft.id));

  return {
    place,
    draft,
    opens: { dates: opens?.dates === true, here: opens?.here === true },
    posBase:
      place.kind === 'pos' ? await loadPlans(tx, { ...query, prioritizeRule: 'only' }) : null,
    pipelineBase:
      place.kind === 'deal'
        ? await loadBasePlans(
            tx,
            place,
            sale.items.map((item) => item.productId),
            sale.date,
          )
        : null,
    checkout: await loadPlans(tx, { ...query, prioritizeRule: 'exclude' }),
  };
};

export type Loaded = Awaited<ReturnType<typeof loadSale>>;

/** What the database says of the sale with the draft saved, which is then rolled back. */
export const loadTry = (member: PluginMember, input: Input, sale: Sale) =>
  rolledBack(member.orgId, (tx) => loadSale(tx, member, input, sale));
