import { enqueueJob } from '@erxes/plugin-sdk';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { core, EVENTS, LEAD_JOB, TIMELINES } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvents } from '#/db/core-functions.ts';
import { deals } from '#/db/schema/deals.ts';
import { stages } from '#/db/schema/pipelines.ts';
import { posOrders } from '#/db/schema/pos.ts';
import { logger } from '#/logger.ts';
import { dealLink } from '#/modules/deals/activity.ts';
import { goneFromCore } from '#/modules/shared.ts';
import { orderEntity } from '#/modules/pos/activity.ts';

// A won deal's customer and company, and a paid POS order's buyer, become
// customers in core if they are leads. Right after the change commits the
// plugin asks core; the change also queues a core job a minute out, which
// core delivers to `/api/jobs/leads.convert` and retries until it lands. Core
// being down never blocks the deal or the payment, nor loses the conversion.

/** What converted them: a deal won, or a POS order paid. */
export const LeadJobPayload = z.object({
  kind: z.enum(['deal', 'pos_order']),
  id: z.string(),
});

type Source = z.infer<typeof LeadJobPayload>;

const OrgRow = z.object({ orgId: z.string() });

const RETRY_AFTER_MS = 60_000;

/**
 * Queues the conversion in the change's transaction; a savepoint keeps the
 * change when queueing fails.
 */
export const queueLeadConversion = async (tx: Tx, source: Source) => {
  try {
    await tx.transaction(async (savepoint) => {
      const { rows } = await savepoint.execute(
        sql`select current_setting('app.org_id') as "orgId"`,
      );

      const { orgId } = OrgRow.parse(rows[0]);

      await enqueueJob(savepoint, {
        orgId,
        name: LEAD_JOB,
        payload: source,
        // After the direct attempt: the job only retries what that missed.
        runAt: new Date(Date.now() + RETRY_AFTER_MS),
        dedupeKey: `${source.kind}:${source.id}`,
      });
    });
  } catch (error) {
    logger.error({ err: error, ...source }, 'lead conversion not queued');
  }
};

interface Converting {
  contacts: { type: 'customer' | 'company'; id: string }[];
  /** Why, after the contact's name: `became a customer: deal Fleet won`. */
  reason: string;
  entity: { entityType: string; entityId: string; link: string };
  payload: Record<string, unknown>;
}

/** A won deal's customer and company; null unless the deal sits in a won stage. */
const fromDeal = async (orgId: string, id: string): Promise<Converting | null> => {
  const [deal] = await withOrg(orgId, (tx) =>
    tx
      .select({
        name: deals.name,
        customerId: deals.customerId,
        companyId: deals.companyId,
        probability: stages.probability,
      })
      .from(deals)
      .innerJoin(stages, eq(stages.id, deals.stageId))
      .where(eq(deals.id, id)),
  );

  if (deal?.probability !== 'won') return null;

  return {
    contacts: [
      ...(deal.customerId ? [{ type: 'customer' as const, id: deal.customerId }] : []),
      ...(deal.companyId ? [{ type: 'company' as const, id: deal.companyId }] : []),
    ],
    reason: `became a customer: deal ${deal.name} won`,
    entity: { entityType: TIMELINES.deal, entityId: id, link: dealLink(id) },
    payload: { dealId: id, name: deal.name },
  };
};

/** A paid POS order's buyer; null unless it was paid. */
const fromPosOrder = async (orgId: string, id: string): Promise<Converting | null> => {
  const [order] = await withOrg(orgId, (tx) =>
    tx
      .select({
        number: posOrders.number,
        buyerType: posOrders.buyerType,
        buyerId: posOrders.buyerId,
        paidAt: posOrders.paidAt,
      })
      .from(posOrders)
      .where(eq(posOrders.id, id)),
  );

  if (!order?.paidAt) return null;

  const buyer =
    order.buyerId && (order.buyerType === 'customer' || order.buyerType === 'company')
      ? [{ type: order.buyerType, id: order.buyerId }]
      : [];

  return {
    contacts: buyer,
    reason: `became a customer: POS order ${order.number} paid`,
    entity: { ...orderEntity(id) },
    payload: { orderId: id, number: order.number },
  };
};

/**
 * The contact's name in core, converted if it was a lead; null when it already was a
 * customer, or core no longer has it.
 */
const convertContact = async (orgId: string, contact: Converting['contacts'][number]) => {
  const client = core.forOrg(orgId);

  const current = await (
    contact.type === 'customer'
      ? client.customers.get({ id: contact.id })
      : client.companies.get({ id: contact.id })
  ).catch(goneFromCore('contacts'));

  if (current?.state !== 'lead') return null;

  if (contact.type === 'customer') {
    await client.customers.update({ id: contact.id, state: 'customer' });
  } else {
    await client.companies.update({ id: contact.id, state: 'customer' });
  }

  return 'primaryName' in current
    ? current.primaryName
    : [current.firstName, current.lastName].filter(Boolean).join(' ');
};

/**
 * Converts the leads a won deal or a paid POS order names, and puts the
 * reason on their timelines and the record's. Runs at least once (after the
 * change and as the job): contacts converted already change nothing. Call
 * outside a transaction.
 */
export const convertLeads = async (orgId: string, source: Source) => {
  const converting =
    source.kind === 'deal'
      ? await fromDeal(orgId, source.id)
      : await fromPosOrder(orgId, source.id);

  if (!converting) return;

  const converted = (
    await Promise.all(
      converting.contacts.map(async (contact) => {
        const name = await convertContact(orgId, contact);

        return name === null ? [] : [{ ...contact, name }];
      }),
    )
  ).flat();

  if (!converted.length) return;

  await withOrg(orgId, (tx) =>
    publishEvents(
      tx,
      converted.map((contact) => ({
        type: EVENTS.leadConverted,
        summary: `${contact.name || 'A lead'} ${converting.reason}`,
        subjectType: contact.type,
        subjectId: contact.id,
        ...converting.entity,
        payload: { ...converting.payload, contactType: contact.type, contactId: contact.id },
      })),
    ),
  );
};

/** `convertLeads` after a change commits: a failure is logged, and the queued job retries it. */
export const convertLeadsQuietly = (orgId: string, source: Source) =>
  convertLeads(orgId, source).catch((error: unknown) => {
    logger.error({ err: error, orgId, ...source }, 'lead not converted; the job retries');
  });
