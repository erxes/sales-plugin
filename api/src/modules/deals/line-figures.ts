import { Currency } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { dealLines } from '#/db/schema/deals.ts';
import { callsCore } from '#/orpc.ts';
import { assertStageAllows } from '#/modules/pipelines/visibility.ts';
import { Id } from '#/modules/shared.ts';
import { publishLines } from './activity.ts';
import { dealFor } from './deals.service.ts';
import { followLines } from './follow-lines.ts';
import { lineAmounts, linesOf, lockDeal, refreshTotals } from './lines.service.ts';
import { DealLine, Money } from './schemas.ts';

// What the tab's footer and its VAT button change on many lines at once.

type Line = Awaited<ReturnType<typeof linesOf>>[number];

/** The values a line takes, by line id. */
type Changes = Map<string, Partial<typeof dealLines.$inferInsert>>;

const Percent = z.number().min(0).max(100);

const grossOf = (line: Line) => Math.round(line.quantity * line.unitPrice);

/** `total` split by `weights` in whole units that add up to it. */
const spread = (total: number, weights: number[]) => {
  const sum = weights.reduce((all, weight) => all + weight, 0);

  // Each share is the rounded running total less the one before it, so no unit is lost.
  const upTo = (count: number) =>
    sum === 0
      ? 0
      : Math.round(
          (total * weights.slice(0, count).reduce((all, weight) => all + weight, 0)) / sum,
        );

  return weights.map((_, index) => upTo(index + 1) - upTo(index));
};

/**
 * Changes the deal's lines in one transaction, then lets pricing, the coupon and points
 * follow; returns the lines as they end up.
 */
const changeLines = async (
  member: PluginMember,
  inOrg: <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>,
  dealId: string,
  change: (lines: Line[]) => Changes,
) => {
  await inOrg(async (tx) => {
    await lockDeal(tx, dealId);

    const { deal, stage } = await dealFor(tx, member, dealId);

    assertStageAllows(member, stage.canEditMemberIds, 'edit deals in');

    const lines = await linesOf(tx, deal.id);
    const changes = change(lines);
    const changed = lines.filter((line) => changes.has(line.id));

    // One at a time: the transaction holds one connection.
    await changed.reduce<Promise<unknown>>(
      (previous, line) =>
        previous.then(() =>
          tx
            .update(dealLines)
            .set(changes.get(line.id) ?? {})
            .where(eq(dealLines.id, line.id)),
        ),
      Promise.resolve(),
    );

    if (changed.length) {
      await refreshTotals(tx, deal.id);
      await publishLines(tx, member, deal, 'changed', changed);
    }
  });

  await followLines(member.orgId, dealId, member.userId);

  return withOrg(member.orgId, (tx) => linesOf(tx, dealId));
};

/**
 * The footer's figures for one currency: the member's own discount on every used line, as a
 * percent of each or as one amount spread by their gross, and their tax percent.
 */
const adjust = callsCore(permission('deal.manage'))
  .route({
    summary: "Set a discount (percent or amount) and tax percent on a deal's lines in one currency",
  })
  .input(
    z
      .object({
        dealId: Id,
        currency: Currency,
        discountPercent: Percent.optional(),
        discountAmount: Money.optional(),
        taxPercent: Percent.optional(),
      })
      .refine(
        (input) => input.discountPercent === undefined || input.discountAmount === undefined,
        'A discount percent or an amount, not both',
      )
      .refine(
        (input) =>
          input.discountPercent !== undefined ||
          input.discountAmount !== undefined ||
          input.taxPercent !== undefined,
        'Nothing to change',
      ),
  )
  .output(z.array(DealLine))
  .handler(({ input, context: { member, inOrg } }) =>
    changeLines(member, inOrg, input.dealId, (all) => {
      const lines = all.filter(
        (line) => line.used && !line.bonus && line.currency === input.currency,
      );

      const gross = lines.map(grossOf);

      const shares =
        input.discountAmount === undefined
          ? null
          : spread(
              Math.min(
                input.discountAmount,
                gross.reduce((sum, value) => sum + value, 0),
              ),
              gross,
            );

      return new Map(
        lines.map((line, index) => {
          const own =
            input.discountPercent === undefined
              ? shares
                ? { discountPercent: 0, manualDiscount: shares[index] ?? 0 }
                : line
              : { discountPercent: input.discountPercent, manualDiscount: 0 };

          const values = {
            discountPercent: own.discountPercent,
            taxPercent: input.taxPercent ?? line.taxPercent,
          };

          return [
            line.id,
            {
              ...values,
              ...lineAmounts({ ...line, ...values, manualDiscount: own.manualDiscount }),
            },
          ];
        }),
      );
    }),
  );

/**
 * Takes `percent` VAT out of the unit price of every line that still has it in, as when the
 * prices included VAT and the deal shows it as tax.
 */
const applyVat = callsCore(permission('deal.change_prices'))
  .route({
    summary: 'Take a VAT percent out of the unit price of each deal line that still includes it',
  })
  .input(z.object({ dealId: Id, percent: z.number().gt(0).max(100) }))
  .output(z.array(DealLine))
  .handler(({ input, context: { member, inOrg } }) =>
    changeLines(
      member,
      inOrg,
      input.dealId,
      (lines) =>
        new Map(
          lines
            .filter((line) => !line.vatApplied && !line.bonus)
            .map((line) => {
              const unitPrice = Math.round((line.unitPrice * 100) / (100 + input.percent));

              return [
                line.id,
                { unitPrice, vatApplied: true, ...lineAmounts({ ...line, unitPrice }) },
              ];
            }),
        ),
    ),
  );

export const lineFigureProcedures = { adjust, applyVat };
