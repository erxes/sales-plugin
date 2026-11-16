import { expect, expectAccessible, test, unique } from './fixtures.ts';

test('a department is added under another, and moves up when that one goes', async ({
  page,
  sales,
  errors,
}) => {
  const parent = await sales.teams.create({ kind: 'department', name: `Sales ${unique()}` });
  const child = `Retail ${unique()}`;

  await page.goto('/sales/settings/teams');
  await page.getByRole('button', { name: 'Add department' }).click();

  await expect(page).toHaveURL(/\/new$/);

  await page.getByLabel('Name').fill(child);
  await page.getByRole('button', { name: /^Under:/ }).click();
  await page.getByPlaceholder('Search', { exact: true }).fill(parent.name);
  await page.getByRole('option', { name: parent.name }).click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByText(`${parent.name} › ${child}`)).toBeVisible();
  await expect(sales.teams.list({ kind: 'department' })).resolves.toContainEqual(
    expect.objectContaining({ name: child, parentId: parent.id }),
  );
  await expectAccessible(page);

  await page.getByRole('button', { name: `${parent.name} actions`, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText(`${parent.name} › ${child}`)).toBeHidden();
  await expect(page.getByText(child, { exact: true })).toBeVisible();
  await expect(sales.teams.list({ kind: 'department' })).resolves.toContainEqual(
    expect.objectContaining({ name: child, parentId: null }),
  );
  expect(errors).toEqual([]);
});

test('a pipeline is kept to a department, and its deals filtered by one', async ({
  page,
  sales,
  errors,
}) => {
  const team = await sales.teams.create({ kind: 'department', name: `Field ${unique()}` });
  const board = await sales.boards.create({ name: `Board ${unique()}` });

  const pipeline = await sales.pipelines.create({
    boardId: board.id,
    name: 'Field sales',
    stages: [{ name: 'Open' }],
  });

  const [open] = (await sales.pipelines.get({ id: pipeline.id })).stages;
  const ours = `Ours ${unique()}`;
  const theirs = `Theirs ${unique()}`;

  await sales.deals.create({ stageId: open?.id ?? '', name: ours, departmentIds: [team.id] });
  await sales.deals.create({ stageId: open?.id ?? '', name: theirs });

  await page.goto(`/sales/settings/pipelines/${pipeline.id}`);
  await page.getByRole('button', { name: /^Departments:/ }).click();
  await page.getByPlaceholder('Search', { exact: true }).fill(team.name);
  await page.getByRole('option', { name: team.name }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(async () => (await sales.pipelines.get({ id: pipeline.id })).departmentIds)
    .toEqual([team.id]);

  await page.goto(`/sales/deals/${pipeline.id}?view=list`);
  await expect(page.getByRole('cell', { name: theirs })).toBeVisible();
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('option', { name: 'Departments' }).click();
  await page.getByRole('option', { name: team.name, exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('cell', { name: ours })).toBeVisible();
  await expect(page.getByRole('cell', { name: theirs })).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`departmentIds.+${team.id}`));
  await expectAccessible(page);
  expect(errors).toEqual([]);
});
