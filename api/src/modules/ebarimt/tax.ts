import type { EbarimtLineTaxInfo, EbarimtProductGroup, EbarimtTaxInfo } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { core } from '#/core.ts';
import { logger } from '#/logger.ts';
import { allPages } from '#/modules/deals/catalog.ts';

// Sales taxes its receipts as core taxes its own: by the sale's eBarimt config and the
// organisation's product rules (Settings › Integrations › eBarimt), which core answers for the
// sale's lines (`ebarimt.taxInfo`), and pairs their lines by core's product groups. Sales keeps
// the answer on the sale and its lines and builds the receipt from it. Call these outside a
// transaction.

/** Core taxes at most this many lines a call. */
const LINES_PER_CALL = 2000;

/** Core lists at most this many groups a page. */
const GROUPS_PER_PAGE = 100;

/** How core taxes a sale: its config's base, and each line's exception to it. */
export interface SaleTax {
  taxInfo: EbarimtTaxInfo;
  /** In the lines' order; null: taxed as the sale. */
  lines: (EbarimtLineTaxInfo | null)[];
}

/** A main product sold with a sub product, on one receipt line. */
export type ReceiptGroup = Pick<EbarimtProductGroup, 'mainProductId' | 'subProductId'>;

const chunks = <T>(items: T[], size: number) =>
  items.length
    ? Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
        items.slice(index * size, (index + 1) * size),
      )
    : [[]];

/**
 * The sale's tax by config `ebarimtId` (null: the organisation's default) and the exception of
 * each line, by its product (null: a line typed in by hand). Throws core's refusal
 * (`EBARIMT_NOT_SET_UP`, `NOT_FOUND`) as it is, and 503 when core is out of reach.
 */
export const taxOfLines = async (
  orgId: string,
  ebarimtId: string | null,
  productIds: (string | null)[],
): Promise<SaleTax> => {
  const client = core.forOrg(orgId);

  const answers = await Promise.all(
    chunks(productIds, LINES_PER_CALL).map((ids) =>
      client.ebarimt
        .taxInfo({
          ...(ebarimtId && { ebarimtId }),
          lines: ids.map((productId) => ({ productId })),
        })
        .catch(passCoreError('eBarimt')),
    ),
  );

  const [first] = answers;

  if (!first) throw new Error('eBarimt gave no tax for the sale');

  return { taxInfo: first.taxInfo, lines: answers.flatMap((answer) => answer.lines) };
};

/**
 * A core before erxes/erxes#11261 keeps its product groups from plugins (`MEMBERS_ONLY`). Groups
 * only put two lines on one, never changing a receipt's taxes or totals, so receipts go out
 * without them until core lets sales read them.
 */
const withoutGroups = (orgId: string) => (error: unknown) => {
  if (!(error instanceof ORPCError) || error.code !== 'MEMBERS_ONLY') throw error;

  logger.warn({ orgId }, 'core keeps eBarimt product groups from plugins: receipts pair no lines');

  return [];
};

/** The organisation's active product groups, in the order they apply. */
export const receiptGroups = async (orgId: string): Promise<ReceiptGroup[]> =>
  (
    await allPages((cursor) =>
      core
        .forOrg(orgId)
        .ebarimt.productGroups({ isActive: true, limit: GROUPS_PER_PAGE, cursor })
        .catch(passCoreError('eBarimt')),
    ).catch(withoutGroups(orgId))
  ).map(({ mainProductId, subProductId }) => ({ mainProductId, subProductId }));
