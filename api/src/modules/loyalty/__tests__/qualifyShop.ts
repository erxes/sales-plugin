import { randomUUID } from 'node:crypto';
import { PluginJobDelivery } from '@erxes/core-contract';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { deals, dealStageChanges } from '#/db/schema/deals.ts';
import { posOrders } from '#/db/schema/pos.ts';
import type { PaidAmount } from '#/db/schema/posPayments.ts';
import { LOYALTY_PERIOD_JOB } from '#/loyalty-manifest.ts';
import type { startApp } from '#/test/app.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { walletIn } from './helpers.ts';

// What the tier qualification tests share: an organisation that sells, purchases written at
// the dates a test needs (the database dates what the API writes itself), and core
// delivering the work the wallet queued.

type Client = ReturnType<typeof clientAs>;

type App = Awaited<ReturnType<typeof startApp>>;

/** An organisation with a New → Won pipeline and a till. */
export const shopIn = async (orgId: string) => {
  const client = clientAs(orgId);
  const { stages } = await pipelineWith(client, ['New', 'Won']);
  const [open, won] = stages;
  const till = await client.pos.create({ name: 'Till' });

  return { client, openId: open?.id ?? '', wonId: won?.id ?? '', posId: till.id };
};

/**
 * A customer's deal of `amount`, standing in `stageId` since `at`. `wins` are the moves into a
 * won stage its history keeps; none: a deal from before the history began.
 */
export const dealIn = (
  orgId: string,
  deal: {
    stageId: string;
    customerId: string;
    amount: number;
    at: Date;
    wins?: { stageId: string; at: Date }[];
    payments?: Record<string, number>;
  },
) =>
  withOrg(orgId, async (tx) => {
    const [row] = await tx
      .insert(deals)
      .values({
        orgId,
        stageId: deal.stageId,
        initialStageId: deal.stageId,
        name: 'Sale',
        customerId: deal.customerId,
        totalAmount: deal.amount,
        payments: deal.payments ?? {},
        currency: 'MNT',
        stageChangedAt: deal.at,
        createdBy: 'seed',
      })
      .returning({ id: deals.id });

    if (row && deal.wins?.length) {
      await tx.insert(dealStageChanges).values(
        deal.wins.map((win) => ({
          orgId,
          dealId: row.id,
          stageId: win.stageId,
          probability: 'won' as const,
          createdAt: win.at,
        })),
      );
    }

    return row?.id ?? '';
  });

/** A POS order of `amount` the buyer paid at `paidAt`. */
export const orderIn = (
  orgId: string,
  order: {
    posId: string;
    buyerId: string;
    amount: number;
    paidAt: Date;
    buyerType?: 'customer' | 'company' | 'user';
    status?: 'complete' | 'return';
    paidAmounts?: PaidAmount[];
  },
) =>
  withOrg(orgId, (tx) =>
    tx.insert(posOrders).values({
      orgId,
      posId: order.posId,
      clientId: randomUUID(),
      number: 'N-1',
      status: order.status ?? 'complete',
      buyerType: order.buyerType ?? 'customer',
      buyerId: order.buyerId,
      totalAmount: order.amount,
      paidAmounts: order.paidAmounts ?? [],
      currency: 'MNT',
      paidAt: order.paidAt,
    }),
  );

/** A customer wallet whose tiers follow `fields`' measure: Member, Silver and Gold. */
export const tieredWallet = (
  client: Client,
  thresholds: [number | null, number, number],
  fields: Parameters<typeof walletIn>[1] = {},
) =>
  walletIn(client, {
    tiers: [
      { name: 'Member', threshold: thresholds[0] },
      { name: 'Silver', threshold: thresholds[1] },
      { name: 'Gold', threshold: thresholds[2] },
    ],
    tierMeasure: 'spent',
    ...fields,
  });

const Job = z.object({ id: z.number(), payload: z.record(z.string(), z.unknown()) });

/**
 * Core delivering the period jobs the organisation queued, each once, until none is left:
 * a step of a wallet's pass queues the next. Signed `Bearer core`, which the test file's
 * `verifyCoreJob` takes.
 */
export const jobsOf = (app: App, orgId: string) => {
  const delivered = new Set<number>();

  const deliver = async (job: z.infer<typeof Job>) => {
    delivered.add(job.id);

    const delivery = PluginJobDelivery.parse({
      jobId: String(job.id),
      orgId,
      name: LOYALTY_PERIOD_JOB,
      attempt: 1,
      payload: job.payload,
    });

    const response = await fetch(`${app.url}/api/jobs/${LOYALTY_PERIOD_JOB}`, {
      method: 'POST',
      headers: { authorization: 'Bearer core', 'content-type': 'application/json' },
      body: JSON.stringify(delivery),
    });

    if (response.status !== 204) throw new Error(`Job ${job.id} answered ${response.status}`);
  };

  const run = async (): Promise<void> => {
    const queued = await withOrg(orgId, async (tx) =>
      z
        .array(Job)
        .parse(
          (
            await tx.execute(
              sql`select id, payload from test_core_jobs where name = ${LOYALTY_PERIOD_JOB} order by id`,
            )
          ).rows,
        ),
    );

    const fresh = queued.filter((job) => !delivered.has(job.id));

    if (!fresh.length) return;

    for (const job of fresh) await deliver(job);

    return run();
  };

  return run;
};

/** The name of the tier the customer holds in the wallet, or null. */
export const tierNameOf = async (
  client: Client,
  wallet: { id: string; tiers: { key: string; name: string }[] },
  customerId: string,
) => {
  const account = await client.loyaltyAccounts.ofOwner({
    ownerType: 'customer',
    ownerId: customerId,
  });

  const key = account?.balances.find((balance) => balance.walletId === wallet.id)?.tier ?? null;

  return key === null ? null : (wallet.tiers.find((tier) => tier.key === key)?.name ?? key);
};
