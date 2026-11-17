import { describe, expect, it } from 'vite-plus/test';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';

describe('deal amounts', () => {
  it('totals and places every line when members add lines to one deal at the same time', async () => {
    const orgId = 'org-am1';
    const client = clientAs(orgId);
    const { stages } = await pipelineWith(client, ['Open']);
    const [open = ''] = stages.map((stage) => stage.id);
    const phone = await addProduct(orgId, { name: 'Phone', price: 110_000 });

    const deal = await client.deals.create({ stageId: open, name: 'Many hands' });

    await Promise.all(
      [1, 2, 3, 4, 5, 6].map((quantity) =>
        client.dealLines.add({ dealId: deal.id, lines: [{ productId: phone.id, quantity }] }),
      ),
    );

    const saved = await client.deals.get({ id: deal.id });

    expect(saved.lines).toHaveLength(6);
    expect(new Set(saved.lines.map((line) => line.order)).size).toBe(6);
    expect(saved.totalAmount).toBe(21 * 110_000);
  });
});
