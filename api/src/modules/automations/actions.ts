import type { CoreCall, PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { ACTIONS } from '#/automation-actions.ts';
import { ALL_PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { type ActionOutput, actionRuns } from '#/db/schema/automations.ts';
import { PRIORITIES } from '#/db/schema/deals.ts';
import { insertChecklist, insertItems } from '#/modules/checklists/checklists.service.ts';
import { orgCurrency } from '#/modules/deals/catalog.ts';
import { insertDeal } from '#/modules/deals/create.ts';
import { dealFor } from '#/modules/deals/deals.service.ts';
import { CreateDeal } from '#/modules/deals/schemas.ts';
import { queueDealReceipt } from '#/modules/ebarimt/deal-receipts.ts';
import { queueDealErkhet } from '#/modules/erkhet/hooks.ts';
import { LOYALTY_HANDLERS } from '#/modules/loyalty/actions.ts';
import { syncDealPoints } from '#/modules/loyalty/scores/selling.ts';
import { Id, Ids, Name } from '#/modules/shared.ts';
import { type FollowUp, runInOrg } from '#/orpc.ts';

// Core runs these for automations: `POST <api>/automations/actions/<type>`
// with `{ input, context }`. The answer is the step's output.

type Caller = Pick<CoreCall, 'orgId' | 'userId'> &
  Partial<Pick<CoreCall, 'automationId' | 'runId'>>;

/** Automation inputs arrive as strings from templates; empty means not set. */
const blank = (value: unknown) => (value === '' ? undefined : value);

const optional = <T extends z.ZodType>(schema: T) => z.preprocess(blank, schema.optional());

const DealAction = z.object({
  name: Name,
  stageId: Id,
  description: optional(z.string().max(20_000)),
  assignedUserIds: optional(z.union([Id.transform((id) => [id]), Ids])),
  priority: optional(z.enum(PRIORITIES)),
  closeDate: optional(z.coerce.date()),
});

const ChecklistAction = z.object({
  dealId: Id,
  title: z.string().trim().min(1).max(500),
  items: optional(z.string().max(10_000)),
});

const Body = z.object({
  input: z.record(z.string(), z.unknown()).default({}),
  context: z
    .looseObject({ subject: z.object({ type: z.string(), id: z.string() }).nullish() })
    .default({}),
});

type Subject = z.infer<typeof Body>['context']['subject'];

const contactOf = (subject: Subject) =>
  subject?.type === 'customer'
    ? { customerId: subject.id }
    : subject?.type === 'company'
      ? { companyId: subject.id }
      : {};

/** The automation acts as the member who owns it, with every sales permission. */
const actingMember = ({ orgId, userId }: Caller): PluginMember => ({
  orgId,
  userId,
  role: 'automation',
  permissions: ALL_PERMISSIONS,
  can: () => true,
  tier: null,
  access: 'full',
  canChange: () => true,
  saas: false,
  bundles: [],
});

/** The run's writes and its record commit together; follow-ups run after. */
type Once = (
  work: (tx: Tx, afterCommit: (work: FollowUp) => void) => Promise<ActionOutput>,
) => Promise<ActionOutput>;

const HANDLERS: Record<
  string,
  (caller: Caller, once: Once, input: unknown, subject: Subject) => Promise<ActionOutput>
> = {
  [ACTIONS.dealCreate]: async (caller, once, input, subject) => {
    const member = actingMember(caller);

    const fields = CreateDeal.omit({ lines: true }).parse({
      ...DealAction.parse(input),
      ...contactOf(subject),
    });

    const currency = await orgCurrency(caller.orgId);

    return once(async (tx, afterCommit) => {
      const deal = await insertDeal(tx, member, fields, [], currency);

      await queueDealReceipt(tx, member, deal, afterCommit);
      await queueDealErkhet(tx, member, deal, afterCommit, 'created');
      await syncDealPoints(
        tx,
        caller.orgId,
        { createdBy: caller.userId },
        deal.id,
        undefined,
        afterCommit,
      );

      return { dealId: deal.id, number: deal.number, name: deal.name };
    });
  },
  [ACTIONS.checklistCreate]: (caller, once, input) => {
    const { dealId, title, items } = ChecklistAction.parse(input);

    return once(async (tx) => {
      await dealFor(tx, actingMember(caller), dealId);

      const checklist = await insertChecklist(tx, caller, { dealId, title });
      const added = await insertItems(tx, caller, checklist.id, items ?? '');

      return { checklistId: checklist.id, title: checklist.title, items: added.length };
    });
  },
  ...LOYALTY_HANDLERS,
};

export const isAction = (type: string) => type in HANDLERS;

/**
 * Runs an action once per idempotency key: a retry gets the first answer,
 * and the action's writes and its record commit together.
 */
export const runAction = async (caller: Caller, type: string, key: string, body: unknown) => {
  const handler = HANDLERS[type];

  if (!handler) throw new Error(`No action ${type}`);

  const [done] = await withOrg(caller.orgId, (tx) =>
    tx.select({ output: actionRuns.output }).from(actionRuns).where(eq(actionRuns.key, key)),
  );

  if (done) return done.output;

  const { input, context } = Body.parse(body);

  return handler(
    caller,
    (work) =>
      runInOrg(caller.orgId, async (tx, afterCommit) => {
        const output = await work(tx, afterCommit);

        await tx.insert(actionRuns).values({ orgId: caller.orgId, key, type, output });

        return output;
      }),
    input,
    context.subject,
  );
};
