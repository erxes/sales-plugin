import type { Context, MapKind } from '../common.ts';
import { type DealLinks } from '../deals.ts';
import { NO_STAGE } from '../pipelines.ts';

/** Synthetic old documents (as the import reads them: `_id` as `id`) go through the converters with these. */

const merged: Partial<Record<MapKind, Record<string, string>>> = {
  user: { oldUser: 'coreUser' },
  customer: { oldCustomer: 'coreCustomer' },
  field: { oldField: 'coreField' },
};

export const context: Context = {
  orgId: 'org-1',
  currency: 'MNT',
  mapId: (kind, id) => merged[kind]?.[id] ?? id,
};

export const links: DealLinks = {
  stageOf: (stageId) => (stageId === 'stage-1' ? stageId : NO_STAGE.stageId),
  labelsIn: (_stageId, labelIds, tagIds) => [...labelIds, ...tagIds.map((tag) => `${tag}/pipe-1`)],
  contacts: (_dealId, doc) => ({
    customerId: doc.customerId ?? 'coreCustomer',
    companyId: null,
    relations: [{ dealId: 'deal-2' }],
  }),
  productName: (productId) => (productId === 'product-1' ? 'Cola' : null),
};

export const rowOf = <R>(converted: { row: R } | { skip: string }) => {
  if ('skip' in converted) throw new Error(converted.skip);

  return converted.row;
};
