import { pgTableCreator } from 'drizzle-orm/pg-core';

/**
 * Every table is `sales_<name>`: the plugin shares core's database, and core
 * gives its role rights on its own tables only. Name indexes and constraints
 * in full (`sales_items_org_created_idx`).
 */
export const table = pgTableCreator((name) => `sales_${name}`);
