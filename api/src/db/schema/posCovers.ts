import { foreignKey, index, jsonb, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { createdAt, id, orgId, updatedAt } from '../columns.ts';
import { table } from '../table.ts';
import { pos } from './pos.ts';
import type { CoverDetail } from './posPayments.ts';

// A till's cash-ups ("covers"), which its POS hub pushes once the cashier confirms them
// (modules/pos/client), and the ones the office sent back to be corrected.

export const COVER_STATUSES = ['new', 'confirm'] as const;

/** A cashier's cash-up: what the till took per payment kind over a shift. */
export const posCovers = table(
  'pos_covers',
  {
    id: id(),
    orgId: orgId(),
    posId: text().notNull(),
    clientId: text().notNull(),
    status: text({ enum: COVER_STATUSES }).notNull().default('new'),
    beginAt: timestamp({ withTimezone: true }),
    endAt: timestamp({ withTimezone: true }),
    description: text(),
    /** The cashier: a core team member. */
    userId: text(),
    details: jsonb().$type<CoverDetail[]>().notNull().default([]),
    /** A note from the office, which the POS client never changes. */
    note: text(),
    updatedBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_pos_covers_org_client_key').on(t.orgId, t.posId, t.clientId),
    index('sales_pos_covers_org_end_idx').on(t.orgId, t.endAt),
    foreignKey({
      columns: [t.orgId, t.posId],
      foreignColumns: [pos.orgId, pos.id],
      name: 'sales_pos_covers_pos_fk',
    }).onDelete('cascade'),
  ],
);

/**
 * A cash-up the office deleted, on its way back to its till. The POS hub asks for these, opens
 * each for the cashier to correct and confirm again, and says once it has.
 */
export const posCoverReopenings = table(
  'pos_cover_reopenings',
  {
    id: id(),
    orgId: orgId(),
    posId: text().notNull(),
    /** The cash-up's id on the hub. */
    clientId: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('sales_pos_cover_reopenings_org_client_key').on(t.orgId, t.posId, t.clientId),
    foreignKey({
      columns: [t.orgId, t.posId],
      foreignColumns: [pos.orgId, pos.id],
      name: 'sales_pos_cover_reopenings_pos_fk',
    }).onDelete('cascade'),
  ],
);
