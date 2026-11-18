import type * as Sdk from '@erxes/plugin-sdk';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { startApp } from '#/test/app.ts';
import { pipelineWith } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { startErkhet } from '#/test/fake-erkhet.ts';
import { connect, runErkhetJobs } from './helpers.ts';

// Core signs jobs; here the token `core` stands for a valid signature.
vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();
  const contract = await import('@erxes/core-contract');

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined | null, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return contract.PluginJobDelivery.parse(JSON.parse(body));
    },
  };
});

const erkhet = await startErkhet();
const app = await startApp();

afterEach(() => {
  Object.assign(erkhet.control, { refuse: null, down: false, delayMs: 0 });
});

afterAll(async () => {
  app.close();
  await erkhet.close();
});

/** A deal moved into a sale stage, its log made; Erkhet down as it moved when `down`. */
const soldDeal = async (orgId: string, down: boolean) => {
  const client = await connect(orgId, erkhet);
  const { stages } = await pipelineWith(client, ['New', 'Sold']);
  const [open = '', sold = ''] = stages.map((stage) => stage.id);
  const phone = await addProduct(orgId, { name: 'Phone', price: 110_000, code: 'P1' });

  await client.erkhet.saveStageConfig({ stageId: sold, kind: 'sale', title: 'Sale' });

  const deal = await client.deals.create({
    stageId: open,
    name: 'Phone sale',
    lines: [{ productId: phone.id, quantity: 1 }],
  });

  erkhet.control.down = down;
  await client.deals.move({ id: deal.id, stageId: sold });
  erkhet.control.down = false;

  const logs = async () => (await client.erkhet.syncLogs({ contentId: deal.id })).items;
  const [log] = await logs();

  return { logs, logId: log?.id ?? '', dealId: deal.id };
};

/** Puts the log back where a crash leaves it: pending, sent `sentAgo` ago or never. */
const crashed = (orgId: string, id: string, sentAgo: string | null) =>
  withOrg(orgId, (tx) =>
    tx.execute(sql`update sales_erkhet_sync_logs
      set status = 'pending', error = null, response = null,
        sent_at = case when ${sentAgo}::interval is null then null else now() - ${sentAgo}::interval end
      where id = ${id}`),
  );

describe('Erkhet documents outlive failures', () => {
  it('takes over a document a crash left pending, once its send is stuck', async () => {
    const orgId = 'org-ek1';
    const { logs, logId } = await soldDeal(orgId, false);
    const before = erkhet.received.length;

    // The process died after the deal committed, before it sent the document.
    await crashed(orgId, logId, null);
    expect(await runErkhetJobs(app, orgId)).toEqual([204]);
    expect(erkhet.received.length).toBe(before + 1);

    // The process died while it sent: another send waits two minutes before it takes over.
    await crashed(orgId, logId, '30 seconds');
    expect(await runErkhetJobs(app, orgId)).toEqual([500]);
    expect(erkhet.received.length).toBe(before + 1);

    await crashed(orgId, logId, '3 minutes');
    expect(await runErkhetJobs(app, orgId)).toEqual([204]);
    expect(erkhet.received.length).toBe(before + 2);
    expect(await logs()).toMatchObject([{ status: 'success' }]);
  });

  it('sends a document once when several sends reach it at the same time', async () => {
    const orgId = 'org-ek2';
    const { logs } = await soldDeal(orgId, true);
    const before = erkhet.received.length;

    erkhet.control.delayMs = 200;

    const statuses = await Promise.all([1, 2, 3].map(() => runErkhetJobs(app, orgId)));

    // One send took it; the others found it pending and come back later.
    expect(statuses.flat().toSorted((a, b) => a - b)).toEqual([204, 500, 500]);
    expect(erkhet.received.length).toBe(before + 1);
    expect(await logs()).toMatchObject([{ status: 'success' }]);
  });

  it('fails, without retrying, a document whose deal was deleted before the job ran', async () => {
    const orgId = 'org-ek4';
    const client = await connect(orgId, erkhet);
    const { logs, dealId } = await soldDeal(orgId, true);

    await client.deals.remove({ id: dealId });

    expect(await runErkhetJobs(app, orgId)).toEqual([204]);
    expect(await logs()).toMatchObject([{ status: 'failed' }]);
  });

  it('keeps a refused document refused when core delivers its job', async () => {
    const orgId = 'org-ek3';

    erkhet.control.refuse = 'Inventory P1 not found';

    const { logs } = await soldDeal(orgId, false);

    erkhet.control.refuse = null;

    // Erkhet answered: a member fixes the deal and sends it again, the job doesn't.
    expect(await runErkhetJobs(app, orgId)).toEqual([204]);
    expect(await logs()).toMatchObject([{ status: 'failed', error: 'Inventory P1 not found' }]);
  });
});
