import { randomUUID } from 'node:crypto';
import type { EbarimtLineTaxInfo, EbarimtTaxInfo } from '@erxes/core-contract';
import { sql } from 'drizzle-orm';
import { bigint, doublePrecision, jsonb, numeric, text, timestamp } from 'drizzle-orm/pg-core';

/** A text id; imported records keep theirs. */
export const id = () =>
  text()
    .primaryKey()
    .$defaultFn(() => randomUUID());

/** The core organisation. Row-level security shows a transaction only its own rows. */
export const orgId = () => text().notNull();

/** Money in the organisation's currency's smallest unit (₮1,500 → 150000), as core keeps it. */
export const money = () => bigint({ mode: 'number' });

/** A count of units to four decimal places (1.25 kg), as accounting keeps it. */
export const quantity = () => numeric({ precision: 18, scale: 4, mode: 'number' });

/** `clock_timestamp()`: rows written in one transaction keep their order. */
export const createdAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .default(sql`clock_timestamp()`);

export const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const emptyTextArray = sql`'{}'::text[]`;

/**
 * What a seller (a POS, a pipeline) is paid through, by core's ids: the payment gateways it
 * offers, first shown first (none: the organisation's default), and the eBarimt config that
 * issues its receipts (null: the organisation's default). Ids core no longer has are ignored.
 */
export const paymentChoice = () => ({
  paymentGatewayIds: text().array().notNull().default(emptyTextArray),
  ebarimtId: text(),
});

/** Ordering in a list: a row moved between two others takes the midpoint. */
export const sortOrder = () => doublePrecision().notNull().default(0);

/**
 * How eBarimt taxed the sale when it was made, as core's `ebarimt.taxInfo` answered: its config's
 * VAT and city tax. Null while it is not taxed: no receipt yet, or no eBarimt.
 */
export const saleTaxInfo = () => jsonb().$type<EbarimtTaxInfo>();

/** The line's exception to its sale's `taxInfo` (VAT-free, 0 %, left off, a city tax); null: none. */
export const lineTaxInfo = () => jsonb().$type<EbarimtLineTaxInfo>();
