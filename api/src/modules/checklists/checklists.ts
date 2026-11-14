import type { PluginMember } from '@erxes/plugin-sdk';
import { asc, eq, inArray, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { checklistItems, checklists } from '#/db/schema/deals.ts';
import { reads, writes } from '#/orpc.ts';
import { dealFor } from '#/modules/deals/deals.service.ts';
import { applyOrder, columnsOf, found, Id, Reorder } from '#/modules/shared.ts';

const listColumns = columnsOf(checklists);
const itemColumns = columnsOf(checklistItems);
const manage = permission('deal.manage');
const Title = z.string().trim().min(1).max(500);

/** The deal behind a checklist, so the member's view of the deal decides. */
const checklistFor = async (tx: Tx, member: PluginMember, id: string) => {
  const checklist = found('checklist')(
    await tx.select().from(checklists).where(eq(checklists.id, id)),
  );

  await dealFor(tx, member, checklist.dealId);

  return checklist;
};

const itemFor = async (tx: Tx, member: PluginMember, id: string) => {
  const item = found('item')(
    await tx.select().from(checklistItems).where(eq(checklistItems.id, id)),
  );

  await checklistFor(tx, member, item.checklistId);

  return item;
};

/** Past the last order among the rows the condition matches. */
const nextOrder = async (tx: Tx, of: typeof checklists | typeof checklistItems, where: SQL) => {
  const [row] = await tx
    .select({ order: sql<number>`coalesce(max(${of.order}), -1) + 1` })
    .from(of)
    .where(where);

  return row?.order ?? 0;
};

/** A deal's checklists with their items and how many are checked. */
const list = reads(permission('deal.view'))
  .input(z.object({ dealId: Id }))
  .handler(async ({ input, context: { tx, member } }) => {
    await dealFor(tx, member, input.dealId);

    const lists = await tx
      .select(listColumns)
      .from(checklists)
      .where(eq(checklists.dealId, input.dealId))
      .orderBy(asc(checklists.order), asc(checklists.createdAt));
    const items = lists.length
      ? await tx
          .select(itemColumns)
          .from(checklistItems)
          .where(
            inArray(
              checklistItems.checklistId,
              lists.map((checklist) => checklist.id),
            ),
          )
          .orderBy(asc(checklistItems.order), asc(checklistItems.createdAt))
      : [];

    return lists.map((checklist) => {
      const own = items.filter((item) => item.checklistId === checklist.id);

      return {
        ...checklist,
        items: own,
        checked: own.filter((item) => item.checked).length,
      };
    });
  });

const create = writes(manage)
  .input(z.object({ dealId: Id, title: Title }))
  .handler(async ({ input, context: { tx, member } }) => {
    await dealFor(tx, member, input.dealId);

    return found('checklist')(
      await tx
        .insert(checklists)
        .values({
          ...input,
          orgId: member.orgId,
          order: await nextOrder(tx, checklists, eq(checklists.dealId, input.dealId)),
          createdBy: member.userId,
        })
        .returning(listColumns),
    );
  });

const rename = writes(manage)
  .input(z.object({ id: Id, title: Title }))
  .handler(async ({ input, context: { tx, member } }) => {
    await checklistFor(tx, member, input.id);

    return found('checklist')(
      await tx
        .update(checklists)
        .set({ title: input.title })
        .where(eq(checklists.id, input.id))
        .returning(listColumns),
    );
  });

const remove = writes(manage)
  .input(z.object({ id: Id }))
  .handler(async ({ input, context: { tx, member } }) => {
    await checklistFor(tx, member, input.id);
    await tx.delete(checklists).where(eq(checklists.id, input.id));

    return { id: input.id };
  });

/** Adds one item per line of `content`, as pasting a list does. */
const addItems = writes(manage)
  .input(z.object({ checklistId: Id, content: z.string().trim().min(1).max(10_000) }))
  .handler(async ({ input, context: { tx, member } }) => {
    await checklistFor(tx, member, input.checklistId);

    const start = await nextOrder(
      tx,
      checklistItems,
      eq(checklistItems.checklistId, input.checklistId),
    );
    const contents = input.content
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    return tx
      .insert(checklistItems)
      .values(
        contents.map((content, index) => ({
          content,
          checklistId: input.checklistId,
          order: start + index,
          orgId: member.orgId,
          createdBy: member.userId,
        })),
      )
      .returning(itemColumns);
  });

const updateItem = writes(manage)
  .input(
    z.object({
      id: Id,
      content: z.string().trim().min(1).max(2000).optional(),
      checked: z.boolean().optional(),
    }),
  )
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    await itemFor(tx, member, id);

    return found('item')(
      await tx
        .update(checklistItems)
        .set(fields)
        .where(eq(checklistItems.id, id))
        .returning(itemColumns),
    );
  });

const removeItem = writes(manage)
  .input(z.object({ id: Id }))
  .handler(async ({ input, context: { tx, member } }) => {
    await itemFor(tx, member, input.id);
    await tx.delete(checklistItems).where(eq(checklistItems.id, input.id));

    return { id: input.id };
  });

const reorderItems = writes(manage)
  .input(Reorder)
  .handler(({ input, context: { tx } }) => applyOrder(tx, checklistItems, input.ids));

export const checklistProcedures = {
  list,
  create,
  rename,
  remove,
  addItems,
  updateItem,
  removeItem,
  reorderItems,
};
