import { openIn } from './deals.ts';
import { answerTo, expect, expectAccessible, test, unique, unitIn } from './fixtures.ts';

test('departments come from core, and one moves up when its parent goes there', async ({
  page,
  api,
  sales,
  errors,
}) => {
  const parent = await unitIn(api, sales, { kind: 'department', name: `Sales ${unique()}` });

  const child = await unitIn(api, sales, {
    kind: 'department',
    name: `Retail ${unique()}`,
    parentId: parent.id,
  });

  await page.goto('/sales/settings/boards');
  await page.getByRole('link', { name: 'Branches and departments' }).click();
  await expect(page).toHaveURL(/\/settings\/structure/);

  await api.units.remove({ id: parent.id });
  await expect
    .poll(async () => (await sales.teams.list({ kind: 'department' })).map((team) => team.id))
    .not.toContain(parent.id);
  await expect(sales.teams.list({ kind: 'department' })).resolves.toContainEqual(
    expect.objectContaining({ id: child.id, parentId: null }),
  );
  expect(errors).toEqual([]);
});

test('a pipeline is kept to a department, and its deals filtered by one', async ({
  page,
  api,
  sales,
  errors,
}) => {
  const team = await unitIn(api, sales, { kind: 'department', name: `Field ${unique()}` });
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

  const listed = answerTo(page, 'deals/list');

  // Deals open on the board until another display is picked; the filter is read off the table.
  await page.goto(`/sales/deals/${pipeline.id}`);
  await openIn(page, pipeline.id, 'Table');
  await listed;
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
