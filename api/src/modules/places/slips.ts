import type { PluginMember } from '@erxes/plugin-sdk';
import { asc, eq, inArray } from 'drizzle-orm';
import type { z } from 'zod';
import { core } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { dealLines, type deals } from '#/db/schema/deals.ts';
import { type PrintGroup, type PrintRule, stagePlaces } from '#/db/schema/places.ts';
import { teams } from '#/db/schema/teams.ts';
import { logger } from '#/logger.ts';
import { lookupProducts } from '#/modules/deals/catalog.ts';
import { dealFor } from '#/modules/deals/deals.service.ts';
import type { Slip } from './schemas.ts';

type Deal = typeof deals.$inferSelect;

type Line = typeof dealLines.$inferSelect;

const NO_BUYER = { name: null, code: null };

/**
 * Who buys, for the slip: the deal's company with its code (its registration number), else its
 * customer, as the old plugin printed them. A slip prints without one when core can't say.
 */
const buyerOf = async ({ orgId, companyId, customerId }: Deal) => {
  const contacts = core.forOrg(orgId);

  try {
    if (companyId) {
      const company = await contacts.companies.get({ id: companyId });

      return { name: company.primaryName, code: company.code };
    }

    if (!customerId) return NO_BUYER;

    const customer = await contacts.customers.get({ id: customerId });

    return {
      name:
        [customer.firstName, customer.lastName].filter(Boolean).join(' ') ||
        customer.primaryEmail ||
        customer.primaryPhone,
      code: customer.code,
    };
  } catch (error) {
    logger.warn({ err: error, orgId, companyId, customerId }, 'slips: could not read the buyer');

    return NO_BUYER;
  }
};

/** The products' codes, by id; a slip prints without them when core can't say. */
const codesOf = async (orgId: string, lines: Line[]) => {
  const ids = lines.flatMap((line) => (line.productId ? [line.productId] : []));

  if (!ids.length) return new Map<string, string | null>();

  try {
    const products = await lookupProducts(orgId, ids);

    return new Map([...products.values()].map((product) => [product.id, product.code]));
  } catch (error) {
    logger.warn({ err: error, orgId }, 'slips: could not read the product codes');

    return new Map<string, string | null>();
  }
};

/** A group's lines: a null branch or department matches lines without one. */
const inGroup = (group: PrintGroup) => (line: Line) =>
  line.branchId === group.branchId && line.departmentId === group.departmentId;

/** Each branch and department the lines went to, once, in line order. */
const placedGroups = (lines: Line[]): PrintGroup[] => [
  ...new Map(
    lines.map(({ branchId, departmentId }) => [
      `${branchId}:${departmentId}`,
      { branchId, departmentId },
    ]),
  ).values(),
];

/** What a stage prints of a deal, read in the organisation's transaction. */
const printedLines = async (tx: Tx, deal: Deal, print: PrintRule) => {
  const lines = await tx
    .select()
    .from(dealLines)
    .where(eq(dealLines.dealId, deal.id))
    .orderBy(asc(dealLines.order));

  const used = lines.filter((line) => line.used);
  const groups = print.groups.length ? print.groups : placedGroups(used);

  const teamIds = groups.flatMap((group) =>
    [group.branchId, group.departmentId].filter((id): id is string => Boolean(id)),
  );

  const names = teamIds.length
    ? await tx
        .select({ id: teams.id, name: teams.name })
        .from(teams)
        .where(inArray(teams.id, teamIds))
    : [];

  return { used, groups, names };
};

/**
 * The slips a deal prints in its stage: one per print group with lines, or, when the stage
 * names no groups, one per branch and department the lines went to. None when the stage prints
 * nothing. The deal and its lines are read in `inOrg`; the buyer and codes from core after.
 */
export const slipsFor = async (
  member: PluginMember,
  inOrg: <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>,
  dealId: string,
): Promise<z.infer<typeof Slip>[]> => {
  const found = await inOrg(async (tx) => {
    const { deal } = await dealFor(tx, member, dealId);

    const [config] = await tx
      .select({ print: stagePlaces.print })
      .from(stagePlaces)
      .where(eq(stagePlaces.stageId, deal.stageId));

    return config?.print
      ? { deal, print: config.print, ...(await printedLines(tx, deal, config.print)) }
      : null;
  });

  if (!found) return [];

  const { deal, print, used, groups, names } = found;
  const [buyer, codes] = await Promise.all([buyerOf(deal), codesOf(deal.orgId, used)]);
  const nameOf = (id: string | null) => names.find((team) => team.id === id)?.name ?? null;

  return groups.flatMap((group) => {
    const own = used.filter(inGroup(group));

    if (!own.length) return [];

    return [
      {
        branchId: group.branchId,
        branchName: nameOf(group.branchId),
        departmentId: group.departmentId,
        departmentName: nameOf(group.departmentId),
        dealName: deal.name,
        dealNumber: deal.number,
        enteredAt: deal.stageChangedAt,
        customerName: buyer.name,
        customerCode: buyer.code,
        headerText: print.headerText,
        footerText: print.footerText,
        // The total in the deal's currency, its lines in their own.
        currency: deal.currency,
        amount: own.reduce((sum, line) => sum + (line.baseAmount ?? 0), 0),
        lines: own.map(({ id, productId, name, unit, quantity, unitPrice, amount, currency }) => ({
          id,
          productId,
          code: (productId && codes.get(productId)) ?? null,
          name,
          unit,
          quantity,
          unitPrice,
          amount,
          currency,
        })),
      },
    ];
  });
};
