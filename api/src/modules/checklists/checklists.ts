import type { PluginMember } from '@erxes/plugin-sdk';
import { asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { checklistItems, checklists } from '#/db/schema/deals.ts';
import { reads, writes } from '#/orpc.ts';
import { publishChecked } from '#/modules/deals/activity.ts';
import { dealFor } from '#/modules/deals/deals.service.ts';
import { applyOrder, found, Id, Removed, Reorder, Reordered } from '#/modules/shared.ts';
import {
  Checklist,
  ChecklistItem,
  insertChecklist,
  insertItems,
  itemColumns,
  listColumns,
} from './checklists.service.ts';

const manage = permission('deal.manage');
const Title = z.string().trim().min(1).max(500);

/** The deal behind a checklist, so the member's view of the deal decides. */
const checklistFor = async (tx: Tx, member: PluginMember, id: string) => {
  const checklist = found('checklist')(
    await tx.select().from(checklists).where(eq(checklists.id, id)),
  );

  const { deal } = await dealFor(tx, member, checklist.dealId);

  return { checklist, deal };
};

/** The item and its deal, if the member can see the deal. */
const itemFor = async (tx: Tx, member: PluginMember, id: string) => {
  const item = found('item')(
    await tx.select().from(checklistItems).where(eq(checklistItems.id, id)),
  );

  const { deal } = await checklistFor(tx, member, item.checklistId);

  return { item, deal };
};

/** A deal's checklists with their items and how many are checked. */
const list = reads(permission('deal.view'))
  .route({
    summary: "List a deal's checklists in order, with their items and how many are checked",
  })
  .input(z.object({ dealId: Id }))
  .output(z.array(Checklist.extend({ items: z.array(ChecklistItem), checked: z.number() })))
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
  .route({ summary: 'Add an empty checklist to a deal, placed last' })
  .input(z.object({ dealId: Id, title: Title }))
  .output(Checklist)
  .handler(async ({ input, context: { tx, member } }) => {
    await dealFor(tx, member, input.dealId);

    return insertChecklist(tx, member, input);
  });

const rename = writes(manage)
  .route({ summary: 'Rename a checklist' })
  .input(z.object({ id: Id, title: Title }))
  .output(Checklist)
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
  .route({ summary: 'Delete a checklist and all its items for good' })
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx, member } }) => {
    await checklistFor(tx, member, input.id);
    await tx.delete(checklists).where(eq(checklists.id, input.id));

    return { id: input.id };
  });

/** Adds one item per line of `content`, as pasting a list does. */
const addItems = writes(manage)
  .route({ summary: 'Add items to the end of a checklist, one per non-empty line of the text' })
  .input(z.object({ checklistId: Id, content: z.string().trim().min(1).max(10_000) }))
  .output(z.array(ChecklistItem))
  .handler(async ({ input, context: { tx, member } }) => {
    await checklistFor(tx, member, input.checklistId);

    return insertItems(tx, member, input.checklistId, input.content);
  });

const updateItem = writes(manage)
  .route({
    summary: "Edit a checklist item's text or check it off; checking posts to the deal's activity",
  })
  .input(
    z
      .object({
        id: Id,
        content: z.string().trim().min(1).max(2000).optional(),
        checked: z.boolean().optional(),
      })
      .refine(
        (item) => item.content !== undefined || item.checked !== undefined,
        'Nothing to change',
      ),
  )
  .output(ChecklistItem)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    const { item, deal } = await itemFor(tx, member, id);

    const updated = found('item')(
      await tx
        .update(checklistItems)
        .set(fields)
        .where(eq(checklistItems.id, id))
        .returning(itemColumns),
    );

    if (updated.checked !== item.checked) await publishChecked(tx, member, deal, updated);

    return updated;
  });

const removeItem = writes(manage)
  .route({ summary: 'Delete a checklist item for good' })
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx, member } }) => {
    await itemFor(tx, member, input.id);
    await tx.delete(checklistItems).where(eq(checklistItems.id, input.id));

    return { id: input.id };
  });

const reorderItems = writes(manage)
  .route({ summary: 'Set the order of checklist items from a list of their ids' })
  .input(Reorder)
  .output(Reordered)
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
