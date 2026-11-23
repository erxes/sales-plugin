import { asc, eq, inArray } from 'drizzle-orm';
import type { z } from 'zod';
import { core } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { dealLines, type deals } from '#/db/schema/deals.ts';
import type { PrintGroup, PrintRule } from '#/db/schema/places.ts';
import { teams } from '#/db/schema/teams.ts';
import { logger } from '#/logger.ts';
import type { Slip } from './schemas.ts';

type Deal = typeof deals.$inferSelect;

type Line = typeof dealLines.$inferSelect;

/** The customer's name for the slip; a slip prints without it when core can't say. */
const customerName = async (orgId: string, customerId: string | null) => {
  if (!customerId) return null;

  try {
    const customer = await core.forOrg(orgId).customers.get({ id: customerId });

    return (
      [customer.firstName, customer.lastName].filter(Boolean).join(' ') ||
      customer.primaryEmail ||
      customer.primaryPhone
    );
  } catch (error) {
    logger.warn({ err: error, orgId, customerId }, 'slips: could not read the customer');

    return null;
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

/**
 * The slips a deal prints in a stage: one per print group with lines, or, when
 * the stage names no groups, one per branch and department the lines went to.
 */
export const slipsFor = async (
  tx: Tx,
  deal: Deal,
  print: PrintRule,
): Promise<z.infer<typeof Slip>[]> => {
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

  const [names, customer] = await Promise.all([
    teamIds.length
      ? tx.select({ id: teams.id, name: teams.name }).from(teams).where(inArray(teams.id, teamIds))
      : [],
    customerName(deal.orgId, deal.customerId),
  ]);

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
        customerName: customer,
        headerText: print.headerText,
        footerText: print.footerText,
        // The total in the deal's currency, its lines in their own.
        currency: deal.currency,
        amount: own.reduce((sum, line) => sum + (line.baseAmount ?? 0), 0),
        lines: own.map(({ id, productId, name, unit, quantity, unitPrice, amount, currency }) => ({
          id,
          productId,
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
