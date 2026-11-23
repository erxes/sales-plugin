import { date, doublePrecision, foreignKey, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { createdAt, id, orgId, updatedAt } from '../columns.ts';
import { table } from '../table.ts';
import { deals } from './deals.ts';

/**
 * The exchange rate a deal holds for another currency: 1 `currency` is worth `rate` of
 * `baseCurrency`, the deal's own. Core's rate in force on the day the deal's first line or payment
 * in `currency` came; its lines and payments in `currency` keep it until a member takes the day's
 * rate again.
 */
export const dealRates = table(
  'deal_rates',
  {
    id: id(),
    orgId: orgId(),
    dealId: text().notNull(),
    /** ISO 4217, never the deal's own. */
    currency: text().notNull(),
    rate: doublePrecision().notNull(),
    /** The day core's rate starts (`YYYY-MM-DD`), in the organisation's time zone. */
    rateDate: date({ mode: 'string' }).notNull(),
    /** ISO 4217: the deal's currency, which the rate is against. */
    baseCurrency: text().notNull(),
    createdBy: text().notNull(),
    updatedBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_deal_rates_org_deal_currency_key').on(t.orgId, t.dealId, t.currency),
    foreignKey({
      columns: [t.orgId, t.dealId],
      foreignColumns: [deals.orgId, deals.id],
      name: 'sales_deal_rates_deal_fk',
    }).onDelete('cascade'),
  ],
);
