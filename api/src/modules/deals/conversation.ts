import { type PluginMember, PluginCallError, passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { core, permission } from '#/core.ts';
import { type Tx } from '#/db/client.ts';
import { conversationDeals, deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { visibleDeals } from '#/modules/pipelines/visibility.ts';
import { Id } from '#/modules/shared.ts';
import { reads } from '#/orpc.ts';
import { Deal } from './schemas.ts';

/** Frontline checked channel access as this member. Only Frontline can verify its receipt. */
export const conversationOf = async (member: PluginMember, proof: string) => {
  const response = await core
    .fetchPlugin(member.orgId, 'frontline', '/deal-source', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ proof, userId: member.userId }),
      signal: AbortSignal.timeout(5000),
    })
    .catch((error: unknown) => {
      if (error instanceof PluginCallError && error.status === 403) {
        throw new ORPCError('FORBIDDEN', { message: error.message, cause: error });
      }

      return passCoreError('Frontline')(error);
    });

  if (!response.ok) {
    await response.body?.cancel();

    if (response.status >= 500)
      throw new ORPCError('SERVICE_UNAVAILABLE', { message: 'Frontline is unavailable' });
    throw new ORPCError('FORBIDDEN', { message: 'Cannot verify access to this conversation' });
  }

  return z.object({ conversationId: Id }).parse(await response.json()).conversationId;
};

export const fromConversation = reads(permission('deal.view'))
  .route({ summary: 'The visible deal created from a Frontline conversation' })
  .input(z.object({ conversationId: Id }))
  .output(
    z.object({ deal: Deal.pick({ id: true, name: true }).nullable(), canCreate: z.boolean() }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    // Keep an inaccessible link from offering a second conversion. Its deal stays private.
    const visible = tx
      .select({ id: deals.id, name: deals.name })
      .from(deals)
      .innerJoin(stages, eq(stages.id, deals.stageId))
      .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
      .where(visibleDeals(member))
      .as('visible_deals');

    const [link] = await tx
      .select({ deal: { id: visible.id, name: visible.name } })
      .from(conversationDeals)
      .leftJoin(visible, eq(visible.id, conversationDeals.dealId))
      .where(eq(conversationDeals.conversationId, input.conversationId));

    return {
      deal: link?.deal ?? null,
      canCreate: !link && member.canChange() && member.can(permission('deal.manage')),
    };
  });

/** A concurrent conversion rolls back the second deal and all its side effects. */
export const linkConversation = async (
  tx: Tx,
  orgId: string,
  conversationId: string,
  dealId: string,
) => {
  const [link] = await tx
    .insert(conversationDeals)
    .values({ orgId, conversationId, dealId })
    .onConflictDoNothing()
    .returning({ id: conversationDeals.id });

  if (!link) throw new ORPCError('CONFLICT', { message: 'This conversation already has a deal' });
};
