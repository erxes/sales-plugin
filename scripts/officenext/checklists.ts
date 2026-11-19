import { checklistItems, checklists } from '../../api/src/db/schema/deals.ts';
import { Text } from '../../api/src/legacy/officenext/common.ts';
import { CARD_TYPES } from '../../api/src/legacy/officenext/pipelines.ts';
import {
  convertChecklist,
  convertChecklistItem,
} from '../../api/src/legacy/officenext/checklists.ts';
import { documents, idOf, idsIn, type Run } from './run.ts';
import { type Pending, writeRows } from './writer.ts';

/**
 * Checklists and their items. Old erxes copied the shared collections into each card type's
 * (`purchases_checklists` holds tasks' too), so a checklist lands only when its card is an
 * imported deal, and an item only when its checklist landed.
 */

const whose = (document: Record<string, unknown>) => {
  const type = Text.parse(document.contentType)?.replace(/^cards:/, '') ?? 'deal';

  return CARD_TYPES.some((card) => card === type)
    ? 'its deal no longer exists, or was an empty document'
    : `a ${type}’s checklist: not a sales record`;
};

export const importChecklists = async (run: Run) => {
  const dealIds = await idsIn(run, 'sales_deals');
  const items: Pending<typeof checklists.$inferInsert>[] = [];
  const taken = new Set<string>();

  for (const source of [
    'erxes.sales_checklists',
    'erxes.checklists',
    'erxes.purchases_checklists',
    'erxes_office.checklists',
  ]) {
    for await (const document of documents(run, source)) {
      run.report.seen(source);

      const id = idOf(document);
      const converted = convertChecklist(document, run.context);

      if ('skip' in converted) run.report.skip(source, id, converted.skip);
      else if (taken.has(id))
        run.report.skip(source, id, 'same checklist already taken from an earlier collection');
      else if (!dealIds.has(converted.row.dealId))
        run.report.skip(source, id, dealIds.size ? whose(document) : 'no deals imported yet');
      else {
        taken.add(id);
        items.push({ ...converted, source, id, key: id });
      }
    }
  }

  await writeRows(run.tx, run.report, checklists, checklists.id, items);
};

export const importChecklistItems = async (run: Run) => {
  const checklistIds = await idsIn(run, 'sales_checklists');
  const items: Pending<typeof checklistItems.$inferInsert>[] = [];
  const taken = new Set<string>();

  for (const source of [
    'erxes.sales_checklist_items',
    'erxes.deal_checklist_items',
    'erxes.checklist_items',
    'erxes.purchases_checklist_items',
    'erxes.growthhack_checklist_items',
    'erxes_office.checklist_items',
  ]) {
    for await (const document of documents(run, source)) {
      run.report.seen(source);

      const id = idOf(document);
      const converted = convertChecklistItem(document, run.context);

      if ('skip' in converted) run.report.skip(source, id, converted.skip);
      else if (taken.has(id))
        run.report.skip(source, id, 'same item already taken from an earlier collection');
      else if (!checklistIds.has(converted.row.checklistId))
        run.report.skip(source, id, 'checklist not imported (another card type’s, or its deal’s)');
      else {
        taken.add(id);
        items.push({ ...converted, source, id, key: id });
      }
    }
  }

  await writeRows(run.tx, run.report, checklistItems, checklistItems.id, items);
};
