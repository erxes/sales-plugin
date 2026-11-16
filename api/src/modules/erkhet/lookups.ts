import { ORPCError } from '@orpc/server';
import { inArray } from 'drizzle-orm';
import { core } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { ebarimtProductRules } from '#/db/schema/ebarimt.ts';
import { teams } from '#/db/schema/teams.ts';
import { logger } from '#/logger.ts';
import { categoryTree, lookupProducts } from '#/modules/deals/catalog.ts';
import { looksLikeCompanyNo } from '#/modules/ebarimt/posapi.ts';
import { ruleCovers } from '#/modules/ebarimt/lines.ts';
import type { TaxRule } from './payloads.ts';

// What a document needs from core and from sales' own tables. Core's calls run
// outside any transaction; the table reads take the caller's.

export type Rule = typeof ebarimtProductRules.$inferSelect;

/** The eBarimt rules a stage or POS names. */
export const rulesOf = (tx: Tx, ids: string[]) =>
  ids.length
    ? tx.select().from(ebarimtProductRules).where(inArray(ebarimtProductRules.id, ids))
    : Promise.resolve([]);

/** Branch and department codes by id, from sales' copy of core's units. */
export const teamCodes = async (tx: Tx, ids: (string | null)[]) => {
  const wanted = [...new Set(ids.filter((id) => id !== null))];

  if (!wanted.length) return new Map<string, string>();

  const rows = await tx
    .select({ id: teams.id, code: teams.code })
    .from(teams)
    .where(inArray(teams.id, wanted));

  return new Map(rows.map((row) => [row.id, row.code ?? '']));
};

/** Erkhet's `<branch>_<department>` for a line's units; empty when it names neither. */
export const otherCode = (
  codes: Map<string, string>,
  line: { branchId: string | null; departmentId: string | null },
) =>
  line.branchId || line.departmentId
    ? `${codes.get(line.branchId ?? '') ?? ''}_${codes.get(line.departmentId ?? '') ?? ''}`
    : '';

/** Products by id with the code Erkhet knows them by, and their taxes from the rules. */
export const productsFor = async (
  orgId: string,
  productIds: string[],
  rules: Rule[],
  stageId: string | null,
) => {
  const found = await lookupProducts(orgId, productIds);

  const byCategory = rules.some(
    (rule) => rule.categoryIds.length || rule.excludeCategoryIds.length,
  );

  const pathOf = byCategory ? await categoryTree(orgId) : () => [];

  return new Map(
    [...found].map(([id, product]) => {
      const covering = rules.filter((rule) =>
        ruleCovers(rule, id, pathOf(product.categoryId), stageId),
      );

      const vat = covering.find((rule) => rule.kind === 'vat');
      const cityTax = covering.find((rule) => rule.kind === 'ctax');

      const taxRule: TaxRule = {
        ...(vat && { taxType: vat.taxType ?? undefined, taxCode: vat.taxCode }),
        ...(cityTax && { citytaxCode: cityTax.taxCode, citytaxPercent: cityTax.taxPercent ?? 0 }),
      };

      return [id, { code: product.code ?? '', taxRule }];
    }),
  );
};

const missing = (error: unknown) => {
  if (error instanceof ORPCError && error.status === 404) return null;

  throw new ORPCError('SERVICE_UNAVAILABLE', {
    message: 'erxes contacts could not be reached. Try again shortly.',
    cause: error,
  });
};

/** The buyer's code, and whether it is a company with a registration number (bill type 3). */
export const buyerOf = async (
  orgId: string,
  buyer: { customerId: string | null; companyId: string | null; regNo?: string | null },
) => {
  const client = core.forOrg(orgId);

  const company = buyer.companyId
    ? await client.companies.get({ id: buyer.companyId }).catch(missing)
    : null;

  const companyCode = buyer.regNo ?? company?.code ?? null;

  if (companyCode && looksLikeCompanyNo(companyCode)) {
    return { billType: 3 as const, customerCode: companyCode };
  }

  const customer = buyer.customerId
    ? await client.customers.get({ id: buyer.customerId }).catch(missing)
    : null;

  return { billType: 1 as const, customerCode: customer?.code ?? companyCode ?? '' };
};

/**
 * Team members' emails by id: Erkhet records a document under its seller. One
 * core can't tell is left out, and the document goes without it.
 */
export const emailsOf = async (orgId: string, userIds: (string | null)[]) => {
  const ids = [...new Set(userIds.filter((id) => id !== null))];
  const client = core.forOrg(orgId);

  const found = await Promise.all(
    ids.map((id) =>
      client.users
        .get({ id })
        .then((user) => [id, user.email] as const)
        .catch((error: unknown) => {
          logger.warn({ err: error, orgId, userId: id }, 'no email for the Erkhet document');

          return [id, null] as const;
        }),
    ),
  );

  return new Map(found);
};
