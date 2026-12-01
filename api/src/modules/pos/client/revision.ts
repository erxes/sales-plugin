import { eq, type SQL, sql } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { pos } from '#/db/schema/pos.ts';
import { found } from '#/modules/shared.ts';
import type { PosRef } from './config.ts';

// A POS's config revision counts the changes to what its till pulls. Its hub asks for it every
// 30 s (`GET /pos-client/config/revision`) and pulls the config again when it moved, so what erxes
// saves reaches the till without anyone pressing Sync. Every write its till reads bumps it.

/** Set with a change to the POS's own row that its till reads. */
export const nextRevision = { configRevision: sql`${pos.configRevision} + 1` };

/**
 * A change its tills read, made outside the POS's own row: the POSes `which` picks pull their
 * config again, or every POS of the organisation (products, pricing plans, receipt rules).
 */
export const configChanged = async (tx: Tx, which?: SQL) => {
  await tx.update(pos).set(nextRevision).where(which);
};

/** A core product changed: it may be on any of the organisation's menus. */
export const productChanged = (orgId: string) => withOrg(orgId, (tx) => configChanged(tx));

/** The POS's revision now; the config it pulls carries the one it was built at. */
export const configRevision = ({ orgId, posId }: PosRef) =>
  withOrg(orgId, async (tx) => {
    const { revision } = found('POS')(
      await tx.select({ revision: pos.configRevision }).from(pos).where(eq(pos.id, posId)),
    );

    return { revision };
  });
