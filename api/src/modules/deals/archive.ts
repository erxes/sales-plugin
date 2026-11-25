import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { deals } from '#/db/schema/deals.ts';
import { writes } from '#/orpc.ts';
import { restateDealVouchersQuietly } from '#/modules/loyalty/vouchers/dealRestate.ts';
import { archiveDealVouchers } from '#/modules/loyalty/vouchers/dealSettle.ts';
import { stageFor } from '#/modules/pipelines/visibility.ts';
import { found, Id, inSequence } from '#/modules/shared.ts';
import { publishArchived } from './activity.ts';
import { dealColumns, dealFor } from './deals.service.ts';
import { Deal } from './schemas.ts';

const one = found('deal');

/**
 * Archives or restores the deal. Archived while open, it lets go of its vouchers; restored, its
 * holders' free units come back once it commits.
 */
const setArchived = (archived: boolean) =>
  writes(permission('deal.archive'))
    .route({
      summary: archived
        ? 'Archive a deal; an open one lets go of its vouchers'
        : 'Restore an archived deal; its vouchers apply again',
    })
    .input(z.object({ id: Id }))
    .output(Deal)
    .handler(async ({ input, context: { tx, member, afterCommit } }) => {
      const { deal, stage } = await dealFor(tx, member, input.id);

      const updated = one(
        await tx
          .update(deals)
          .set({ archivedAt: archived ? new Date() : null, updatedBy: member.userId })
          .where(eq(deals.id, input.id))
          .returning(dealColumns),
      );

      if (Boolean(deal.archivedAt) !== archived) {
        await publishArchived(tx, member, [updated], archived);

        if (archived) await archiveDealVouchers(tx, deal.id, stage, member.userId);
        else afterCommit(() => restateDealVouchersQuietly(member.orgId, deal.id, member.userId));
      }

      return updated;
    });

/** Archives every deal in the stage not archived yet; open ones let go of their vouchers. */
const archiveStage = writes(permission('deal.archive'))
  .route({ summary: "Archive all of a stage's deals and return how many were archived" })
  .input(z.object({ stageId: Id }))
  .output(z.object({ archived: z.number() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const { stage } = await stageFor(tx, member, input.stageId);

    const archived = await tx
      .update(deals)
      .set({ archivedAt: new Date(), updatedBy: member.userId })
      .where(and(eq(deals.stageId, input.stageId), isNull(deals.archivedAt)))
      .returning({ id: deals.id, name: deals.name });

    await publishArchived(tx, member, archived, true);
    await inSequence(archived, (deal) => archiveDealVouchers(tx, deal.id, stage, member.userId));

    return { archived: archived.length };
  });

export const archiveProcedures = {
  archive: setArchived(true),
  restore: setArchived(false),
  archiveStage,
};
