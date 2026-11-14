import { eq, type SQL, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import type { Tx } from '#/db/client.ts';
import { checklistItems, checklists } from '#/db/schema/deals.ts';
import { columnsOf, found } from '#/modules/shared.ts';

export const listColumns = columnsOf(checklists);
export const itemColumns = columnsOf(checklistItems);

export const Checklist = createSelectSchema(checklists).omit({ orgId: true });
export const ChecklistItem = createSelectSchema(checklistItems).omit({ orgId: true });

type Author = { orgId: string; userId: string };

/** Past the last order among the rows the condition matches. */
const nextOrder = async (tx: Tx, of: typeof checklists | typeof checklistItems, where: SQL) => {
  const [row] = await tx
    .select({ order: sql<number>`coalesce(max(${of.order}), -1) + 1` })
    .from(of)
    .where(where);

  return row?.order ?? 0;
};

/** A checklist last on the deal; the caller has checked the deal is theirs to change. */
export const insertChecklist = async (
  tx: Tx,
  author: Author,
  input: { dealId: string; title: string },
) =>
  found('checklist')(
    await tx
      .insert(checklists)
      .values({
        ...input,
        orgId: author.orgId,
        order: await nextOrder(tx, checklists, eq(checklists.dealId, input.dealId)),
        createdBy: author.userId,
      })
      .returning(listColumns),
  );

/** One item per non-empty line of `content`, after the checklist's last. */
export const insertItems = async (tx: Tx, author: Author, checklistId: string, content: string) => {
  const contents = content
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  if (!contents.length) return [];

  const start = await nextOrder(tx, checklistItems, eq(checklistItems.checklistId, checklistId));

  return tx
    .insert(checklistItems)
    .values(
      contents.map((line, index) => ({
        content: line,
        checklistId,
        order: start + index,
        orgId: author.orgId,
        createdBy: author.userId,
      })),
    )
    .returning(itemColumns);
};
