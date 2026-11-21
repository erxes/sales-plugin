import { describe, expect, it } from 'vite-plus/test';
import { clientAs } from '#/test/client.ts';
import { addCategory, addProduct } from '#/test/fake-core.ts';

type Rules = {
  productCategoryIds?: string[];
  excludeCategoryIds?: string[];
  productIds?: string[];
  excludeProductIds?: string[];
};

/** A deal in a pipeline with these product rules. */
const dealIn = async (orgId: string, rules: Rules = {}) => {
  const client = clientAs(orgId);
  const board = await client.boards.create({ name: 'Board' });

  const pipeline = await client.pipelines.create({
    boardId: board.id,
    name: 'Pipeline',
    stages: [{ name: 'Open', probability: '10' }],
    ...rules,
  });

  const { stages } = await client.pipelines.get({ id: pipeline.id });
  const deal = await client.deals.create({ stageId: stages[0]?.id ?? '', name: 'Order' });

  return { client, deal };
};

/** Drinks › Tea with two teas, a cola in Drinks, and bread in no category. */
const catalog = async (orgId: string) => {
  const drinks = await addCategory(orgId, 'Drinks');
  const tea = await addCategory(orgId, 'Tea', drinks.id);
  const green = await addProduct(orgId, { name: 'Green tea', categoryId: tea.id });
  const black = await addProduct(orgId, { name: 'Black tea', categoryId: tea.id });
  const cola = await addProduct(orgId, { name: 'Cola', categoryId: drinks.id });
  const bread = await addProduct(orgId, { name: 'Bread' });

  return { drinks, tea, green, black, cola, bread };
};

const names = (page: { items: { name: string }[] }) => page.items.map((product) => product.name);

describe('the products a deal’s lines can take', () => {
  it('pages through core’s catalog, searched and by category, with the count', async () => {
    const { drinks } = await catalog('org-lp1');
    const { client, deal } = await dealIn('org-lp1');

    const first = await client.dealLines.products({ dealId: deal.id, limit: 3 });

    expect(names(first)).toEqual(['Green tea', 'Black tea', 'Cola']);
    expect(first.totalCount).toBe(4);

    const second = await client.dealLines.products({
      dealId: deal.id,
      limit: 3,
      cursor: first.nextCursor ?? '',
    });

    expect(names(second)).toEqual(['Bread']);
    expect(second.nextCursor).toBeNull();

    const teas = await client.dealLines.products({ dealId: deal.id, search: 'tea' });

    expect(names(teas)).toEqual(['Green tea', 'Black tea']);
    expect(teas.totalCount).toBe(2);
    // A category takes in the ones under it.
    expect(
      names(await client.dealLines.products({ dealId: deal.id, categoryId: drinks.id })),
    ).toEqual(['Green tea', 'Black tea', 'Cola']);
  });

  it('lists only what the pipeline sells, as adding a line allows', async () => {
    const { drinks, cola, bread } = await catalog('org-lp2');

    const { client, deal } = await dealIn('org-lp2', {
      productCategoryIds: [drinks.id],
      productIds: [bread.id],
      excludeProductIds: [cola.id],
    });

    const page = await client.dealLines.products({ dealId: deal.id });

    expect(names(page)).toEqual(['Green tea', 'Black tea', 'Bread']);
    // Core counts its own matches, not the pipeline's.
    expect(page.totalCount).toBeNull();

    await expect(
      client.dealLines.add({ dealId: deal.id, lines: [{ productId: cola.id, quantity: 1 }] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: "Cola isn't sold in this pipeline" });
  });

  it('reads on past the products a pipeline leaves out to fill the page', async () => {
    const { tea, green, cola } = await catalog('org-lp3');
    const { client, deal } = await dealIn('org-lp3', { excludeCategoryIds: [tea.id] });

    // Core's pages of two: both teas, then Cola and Bread.
    const page = await client.dealLines.products({ dealId: deal.id, limit: 2 });

    expect(names(page)).toEqual(['Cola', 'Bread']);
    expect(page.nextCursor).toBeNull();

    // Full partway through a page of core's, it goes on after its last product.
    const { client: other, deal: open } = await dealIn('org-lp3', {
      excludeProductIds: [green.id],
    });

    const first = await other.dealLines.products({ dealId: open.id, limit: 2 });

    expect(names(first)).toEqual(['Black tea', 'Cola']);
    expect(first.nextCursor).toBe(cola.id);
    expect(
      names(
        await other.dealLines.products({
          dealId: open.id,
          limit: 2,
          cursor: first.nextCursor ?? '',
        }),
      ),
    ).toEqual(['Bread']);
  });

  it('answers only for a deal the member can see', async () => {
    const { deal } = await dealIn('org-lp4');

    await expect(clientAs('org-lp5').dealLines.products({ dealId: deal.id })).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );
  });
});
