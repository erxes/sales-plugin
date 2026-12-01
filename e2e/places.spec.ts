import { expect, expectAccessible, pageAction, test, unique, unitIn } from './fixtures.ts';

test('a stage places lines in a branch, tries its rule and prints its slip', async ({
  page,
  api,
  sales,
  errors,
}) => {
  // Settings, a deal and its slip with three axe runs: on CI's shared runner it takes about 30 s.
  const board = `Board ${unique()}`;
  const branch = await unitIn(api, sales, { kind: 'branch', name: `Kitchen ${unique()}` });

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
  await pageAction(page, 'Add stage').click();

  await expect(page).toHaveURL(/\/new$/);

  await page.getByRole('button', { name: /^Pipeline:/ }).click();
  await page.getByPlaceholder('Search').fill(board);
  await page.getByRole('option', { name: `${board} / Orders` }).click();
  // The pipeline picker's search is gone before the branch picker opens its own.
  await expect(page.getByPlaceholder('Search')).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Stage', exact: true }).click();
  await page.getByRole('option', { name: 'Cooking' }).click();
  await page.getByRole('tab', { name: 'Places' }).click();
  await page.getByRole('button', { name: 'Add rule' }).click();
  await page.getByRole('button', { name: /^Branch:/ }).click();
  await page.getByRole('dialog', { name: 'Branch' }).getByPlaceholder('Search').fill(branch.name);
  await page.getByRole('option', { name: branch.name }).click();
  // The rule folds to what it takes and where it goes.
  await expect(page.getByRole('button', { name: /^Rule 1/ })).toContainText(
    `Every product → ${branch.name}`,
  );

  // Trying the rule before saving: the soup would go to the kitchen, by rule 1.
  await page.getByRole('tab', { name: 'Try it' }).click();
  await page.getByRole('button', { name: /^Product:/ }).click();
  await page.getByRole('dialog', { name: 'Product' }).getByPlaceholder('Search').fill(product.name);
  await page.getByRole('option', { name: product.name }).click();
  await page.getByRole('button', { name: 'Try', exact: true }).click();

  const tried = page.getByRole('list', { name: 'Where the lines go' });

  await expect(tried).toContainText(branch.name);
  await expect(tried).toContainText('Rule 1');
  await expectAccessible(page);

  await page.getByRole('tab', { name: 'Slips' }).click();
  await page.getByRole('switch', { name: 'Print slips for deals in this stage' }).click();
  await page.getByLabel('Header').fill('Kitchen order');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save' }).click();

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

  const slip = page.getByRole('article').filter({ hasText: 'Kitchen order' });

  // The tab's first render, lines grid and slips together, has taken 5 s on CI's busy runner
  // with no request in flight (trace of a dark run): the slips are asked for only after it.
  await expect(slip.getByText(branch.name)).toBeVisible({ timeout: 20_000 });
  await expect(slip.getByRole('cell', { name: product.name })).toBeVisible();
  // Each line with its unit price: ₮80.00 for the soup.
  await expect(slip.getByRole('cell', { name: /80\.00/ }).first()).toBeVisible();
  await expectAccessible(page);
  expect(errors).toEqual([]);
});
