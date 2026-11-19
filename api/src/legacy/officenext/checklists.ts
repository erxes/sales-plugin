import { z } from 'zod';
import type { checklistItems, checklists } from '#/db/schema/deals.ts';
import {
  Bool,
  type Context,
  type Converted,
  firstTime,
  Id,
  IMPORTER,
  invalid,
  mapOne,
  Num,
  Text,
  When,
} from './common.ts';

/**
 * Old checklists on deals, purchases and growth hacks. Old erxes kept every card type's
 * checklists in one collection (`contentType` says whose), so a checklist is kept only when
 * its card is an imported deal; the script checks that.
 */

const LegacyChecklist = z.object({
  id: Id,
  contentTypeId: Text,
  dealId: Text,
  title: Text,
  order: Num,
  createdUserId: Text,
  createdDate: When,
  createdAt: When,
});

export const convertChecklist = (
  doc: unknown,
  context: Context,
): Converted<typeof checklists.$inferInsert> => {
  const parsed = LegacyChecklist.safeParse(doc);

  if (!parsed.success) return { skip: invalid(parsed.error) };

  const checklist = parsed.data;
  const dealId = checklist.contentTypeId ?? checklist.dealId;

  if (!dealId) return { skip: 'not a checklist: no card' };

  return {
    row: {
      id: checklist.id,
      orgId: context.orgId,
      dealId,
      title: checklist.title ?? 'Checklist',
      order: checklist.order ?? 0,
      createdBy: mapOne(context, 'user', checklist.createdUserId) ?? IMPORTER,
      createdAt: firstTime(checklist.id, checklist.createdDate, checklist.createdAt),
    },
  };
};

const LegacyItem = z.object({
  id: Id,
  checklistId: Text,
  content: Text,
  isChecked: Bool,
  order: Num,
  createdUserId: Text,
  createdDate: When,
  createdAt: When,
});

export const convertChecklistItem = (
  doc: unknown,
  context: Context,
): Converted<typeof checklistItems.$inferInsert> => {
  const parsed = LegacyItem.safeParse(doc);

  if (!parsed.success) return { skip: invalid(parsed.error) };

  const item = parsed.data;

  if (!item.checklistId) return { skip: 'no checklist' };

  if (!item.content) return { skip: 'no content' };

  return {
    row: {
      id: item.id,
      orgId: context.orgId,
      checklistId: item.checklistId,
      content: item.content,
      checked: item.isChecked,
      order: item.order ?? 0,
      createdBy: mapOne(context, 'user', item.createdUserId) ?? IMPORTER,
      createdAt: firstTime(item.id, item.createdDate, item.createdAt),
    },
  };
};
