import { index, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { createdAt, id, orgId } from '../columns.ts';
import { table } from '../table.ts';

// Customers and companies are core's. Sales keeps which ones core merged into which: a till that
// took a sale before the merge pushes it naming the merged-away contact, which means the kept one.

/** The contacts core merges: customers and companies. */
export const MERGED_CONTACTS = ['customer', 'company'] as const;

/** A customer or company core merged into another (`core.customer.merged`): `keptId` is it now. */
export const contactMerges = table(
  'contact_merges',
  {
    id: id(),
    orgId: orgId(),
    contactType: text({ enum: MERGED_CONTACTS }).notNull(),
    mergedId: text().notNull(),
    keptId: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('sales_contact_merges_org_merged_key').on(t.orgId, t.contactType, t.mergedId),
    index('sales_contact_merges_org_kept_idx').on(t.orgId, t.contactType, t.keptId),
  ],
);
