import { and, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { contactMerges } from '#/db/schema/contacts.ts';
import type { OwnerType } from '#/db/schema/loyalty.ts';

/**
 * The contact `id` is now: the one core kept, when it merged `id` away (`followMergedContact`);
 * any other id is itself. A till names the buyer it had when it took the sale.
 */
export const keptContactId = async (tx: Tx, contactType: OwnerType, id: string) => {
  if (contactType === 'user') return id;

  const m = contactMerges;

  const [merged] = await tx
    .select({ keptId: m.keptId })
    .from(m)
    .where(and(eq(m.contactType, contactType), eq(m.mergedId, id)));

  return merged?.keptId ?? id;
};
