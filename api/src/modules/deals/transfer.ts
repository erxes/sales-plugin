import { ORPCError } from '@orpc/server';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { core, permission } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { logger } from '#/logger.ts';
import { PRIORITIES } from '#/db/schema/deals.ts';
import { labels, stages } from '#/db/schema/pipelines.ts';
import { callsCore, reads } from '#/orpc.ts';
import { pipelineFor } from '#/modules/pipelines/visibility.ts';
import { CursorPage, Id, Ids, Name } from '#/modules/shared.ts';
import { orgCurrency } from './catalog.ts';
import { insertDeal } from './create.ts';
import { listDeals } from './list.ts';
import { Deal, DealFilters } from './schemas.ts';

/**
 * Export: the deals the filters match, a page at a time, with where each stands. The UI
 * writes the spreadsheet; names of customers and members come from core there, as lists
 * show them.
 */
const exportDeals = reads(permission('deal.export'))
  .route({ summary: 'Export the deals the filters match for a spreadsheet, up to 1000 per page' })
  .input(
    DealFilters.extend({
      cursor: Id.optional(),
      limit: z.int().min(1).max(1000).default(500),
    }),
  )
  .output(
    CursorPage(
      Deal.extend({ pipelineId: z.string(), stageName: z.string(), pipelineName: z.string() }),
    ),
  )
  .handler(({ input: { cursor, limit, ...filters }, context: { tx, member } }) =>
    listDeals(tx, member, filters, { cursor, limit }),
  );

const ImportRow = z.object({
  /** The spreadsheet's row number, for the errors. */
  line: z.int().min(1),
  name: Name,
  /** A stage of the pipeline by name; none: the pipeline's first stage. */
  stageName: z.string().trim().max(200).optional(),
  description: z.string().max(20_000).optional(),
  priority: z.enum(PRIORITIES).optional(),
  startDate: z.coerce.date().optional(),
  closeDate: z.coerce.date().optional(),
  /** Matched to members in the browser, which knows the team. */
  assignedUserIds: Ids.optional(),
  /** Labels of the pipeline by name; unknown ones are left out. */
  labelNames: z.array(z.string().trim().max(100)).max(20).optional(),
  /** The customer by email or phone; core finds them or adds them. */
  customerEmail: z.string().trim().check(z.email()).max(254).optional(),
  customerPhone: z.string().trim().min(3).max(40).optional(),
  customerName: z.string().trim().max(100).optional(),
});

type ImportRow = z.infer<typeof ImportRow>;

/** Stages and labels match their names whatever the case and spaces. */
const key = (name: string) => name.trim().toLowerCase();

const ImportError = z.object({ line: z.number(), message: z.string() });

/** The customer for a row, found or added in core; null without an email or phone. */
const customerOf = async (orgId: string, row: ImportRow) => {
  if (!row.customerEmail && !row.customerPhone) return null;

  const { customer } = await core.forOrg(orgId).customers.findOrCreate({
    primaryEmail: row.customerEmail,
    primaryPhone: row.customerPhone,
    firstName: row.customerName,
  });

  return customer.id;
};

/**
 * Import: up to 100 rows at a time into a pipeline. Each row is checked on its own, and the
 * ones that fail come back with their line and why; the others become deals, numbered and
 * announced as if made by hand.
 */
const importDeals = callsCore(permission('deal.import'))
  .route({
    summary: 'Import up to 100 rows as deals into a pipeline; returns the rows that failed and why',
  })
  .input(z.object({ pipelineId: Id, rows: z.array(ImportRow).min(1).max(100) }))
  .output(z.object({ created: z.number(), errors: z.array(ImportError) }))
  .handler(async ({ input, context: { member, inOrg } }) => {
    const { stageRows, labelRows } = await withOrg(member.orgId, async (tx) => {
      await pipelineFor(tx, member, input.pipelineId);

      return {
        stageRows: await tx
          .select({ id: stages.id, name: stages.name })
          .from(stages)
          .where(and(eq(stages.pipelineId, input.pipelineId), isNull(stages.archivedAt)))
          .orderBy(asc(stages.order)),
        labelRows: await tx
          .select({ id: labels.id, name: labels.name })
          .from(labels)
          .where(eq(labels.pipelineId, input.pipelineId)),
      };
    });

    const firstStage = stageRows[0];

    if (!firstStage) throw new ORPCError('BAD_REQUEST', { message: 'The pipeline has no stages' });

    const stageByName = new Map(stageRows.map((stage) => [key(stage.name), stage.id]));
    const labelByName = new Map(labelRows.map((label) => [key(label.name), label.id]));
    const errors: z.infer<typeof ImportError>[] = [];

    const checked = await Promise.all(
      input.rows.map(async (row) => {
        const stageId = row.stageName ? stageByName.get(key(row.stageName)) : firstStage.id;

        if (!stageId) {
          errors.push({ line: row.line, message: `No stage named "${row.stageName}"` });

          return null;
        }

        if (row.startDate && row.closeDate && row.startDate > row.closeDate) {
          errors.push({ line: row.line, message: 'The start is after the close date' });

          return null;
        }

        const customerId = await customerOf(member.orgId, row).catch((error: unknown) => {
          logger.warn({ err: error, orgId: member.orgId, line: row.line }, 'import: no customer');
          errors.push({ line: row.line, message: 'The customer could not be found or added' });

          return undefined;
        });

        if (customerId === undefined) return null;

        return { row, stageId, customerId };
      }),
    );

    const ready = checked.flatMap((entry) => (entry ? [entry] : []));
    const currency = await orgCurrency(member.orgId);

    await inOrg(async (tx) => {
      // One at a time: each takes the pipeline's next number.
      await ready.reduce<Promise<unknown>>(
        (previous, { row, stageId, customerId }) =>
          previous.then(() =>
            insertDeal(
              tx,
              member,
              {
                stageId,
                name: row.name,
                description: row.description ?? '',
                priority: row.priority ?? null,
                startDate: row.startDate ?? null,
                closeDate: row.closeDate ?? null,
                assignedUserIds: row.assignedUserIds ?? [],
                labelIds: (row.labelNames ?? []).flatMap(
                  (name) => labelByName.get(key(name)) ?? [],
                ),
                departmentIds: [],
                branchIds: [],
                fileIds: [],
                properties: {},
                payments: {},
                foreignPayments: [],
                isComplete: false,
                customerId,
              },
              [],
              currency,
            ),
          ),
        Promise.resolve(),
      );
    });

    return { created: ready.length, errors: errors.toSorted((a, b) => a.line - b.line) };
  });

export const transferProcedures = { export: exportDeals, import: importDeals };
