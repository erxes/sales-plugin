import { expect, expectAccessible, test, unique } from './fixtures.ts';

test('a stage places lines in a branch and prints its slip', async ({
  page,
  api,
  sales,
  errors,
}) => {
  const board = `Board ${unique()}`;
  const branch = await sales.teams.create({ kind: 'branch', name: `Kitchen ${unique()}` });

  const product = await api.products.create({
    kind: 'goods',
    name: `Soup ${unique()}`,
    price: 8_000,
  });

  const created = await sales.boards.create({ name: board });

  const pipeline = await sales.pipelines.create({
    boardId: created.id,
    name: 'Orders',
    stages: [{ name: 'New' }, { name: 'Cooking' }],
  });

  await page.goto('/sales/settings/places');
  await page.getByRole('button', { name: 'Add stage' }).click();

  const dialog = page.getByRole('dialog');

  await dialog.getByRole('button', { name: /^Pipeline:/ }).click();
  await page.getByPlaceholder('Search').fill(board);
  await page.getByRole('option', { name: `${board} / Orders` }).click();
  // The pipeline picker's search is gone before the branch picker opens its own.
  await expect(page.getByPlaceholder('Search')).toHaveCount(0);
  await dialog.getByRole('combobox', { name: 'Stage', exact: true }).click();
  await page.getByRole('option', { name: 'Cooking' }).click();
  await dialog.getByRole('button', { name: 'Add rule' }).click();
  await dialog.getByRole('button', { name: /^Branch:/ }).click();
  await page.getByPlaceholder('Search').fill(branch.name);
  await page.getByRole('option', { name: branch.name }).click();
  await dialog.getByRole('switch', { name: 'Print slips for deals in this stage' }).click();
  await dialog.getByLabel('Header').fill('Kitchen order');
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByText(`${board} / Orders / Cooking`)).toBeVisible();

  const [fresh, cooking] = (await sales.pipelines.get({ id: pipeline.id })).stages;
  const name = `Table ${unique()}`;

  const deal = await sales.deals.create({
    stageId: fresh?.id ?? '',
    name,
    lines: [{ productId: product.id, quantity: 2 }],
  });

  await sales.deals.move({ id: deal.id, stageId: cooking?.id ?? '' });
  await expect(sales.deals.get({ id: deal.id })).resolves.toMatchObject({
    branchIds: [branch.id],
    lines: [{ branchId: branch.id }],
  });

  // The deal on its own page, where its panel expands to: the slips are under Products.
  await page.goto(`/sales/deal/${deal.id}`);
  await page.getByRole('tab', { name: 'Products' }).click();

  const slips = page.getByRole('region', { name: 'Slips' });

  await expect(slips.getByText('Kitchen order')).toBeVisible();
  await expect(slips.getByText(branch.name)).toBeVisible();
  await expect(slips.getByRole('cell', { name: product.name })).toBeVisible();
  await expectAccessible(page);
  expect(errors).toEqual([]);
});
