import type { Page } from '@playwright/test';
import type { Client } from '@sales/api';
import { expectAccessible, expectError, openRow, test, unique, unitIn } from './fixtures.ts';
import { button, confirmed, expect, expectValues, pick, save, textbox } from './settings.ts';

// Each settings action on boards, pipelines and places, in the browser: a change shows at once
// and after a reload, and a refused one says why. Adding a board, a place and a POS is in deals,
// places and pos.spec.ts; a POS's settings are in pos-settings.spec.ts, its pages in
// setup-actions-pos.spec.ts.

/** Picks `item` in the `owner actions` menu of a board or a settings row. */
const menu = async (page: Page, owner: string, item: string) => {
  await button(page, `${owner} actions`).click();
  await page.getByRole('menuitem', { name: item }).click();
};

/** A board with a pipeline whose first stage, Open, holds a deal; Spare is empty. */
const boardWithDeal = async (sales: Client) => {
  const board = await sales.boards.create({ name: `Busy ${unique()}` });
  const stages = [{ name: 'Open' }, { name: 'Spare' }];
  const pipeline = await sales.pipelines.create({ boardId: board.id, name: 'Busy', stages });
  const [open] = (await sales.pipelines.get({ id: pipeline.id })).stages;

  await sales.deals.create({ stageId: open?.id ?? '', name: `Deal ${unique()}` });

  return { board, pipeline };
};

test('a board is renamed and deleted; one with deals is refused', async ({
  page,
  sales,
  errors,
}) => {
  const { name } = await sales.boards.create({ name: `Board ${unique()}` });
  const { board } = await boardWithDeal(sales);

  await page.goto('/sales/settings/boards');
  await menu(page, name, 'Rename');
  await textbox(page, 'Name').fill(`${name} renamed`);
  await expectAccessible(page);
  await button(page, 'Save').click();
  await menu(page, `${name} renamed`, 'Delete');
  await button(page, 'Confirm').click();
  await expect(page.getByRole('region', { name: `${name} renamed` })).toHaveCount(0);
  await menu(page, board.name, 'Delete');
  await button(page, 'Confirm').click();
  await expect(page.getByText('Archive the board: it still has deals')).toBeVisible();
  await expect(page.getByRole('region', { name: board.name })).toBeVisible();
  expectError(errors, /409/);
});

test('a board with no deals is archived and leaves the list', async ({ page, sales, errors }) => {
  const board = await sales.boards.create({ name: `Old ${unique()}` });

  await page.goto('/sales/settings/boards');
  await menu(page, board.name, 'Archive');
  await expect(page.getByRole('region', { name: board.name })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('region', { name: board.name })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a pipeline’s settings and stages save, and show after a reload', async ({
  page,
  api,
  sales,
  errors,
}) => {
  const team = await unitIn(api, sales, { kind: 'department', name: `Desk ${unique()}` });
  const board = await sales.boards.create({ name: `Board ${unique()}` });
  const stages = [{ name: 'Lead' }, { name: 'Offer' }];
  const { id } = await sales.pipelines.create({ boardId: board.id, name: 'Draft', stages });
  const name = `Pipeline ${unique()}`;
  const offer = (await sales.pipelines.get({ id })).stages[1];

  await page.goto(`/sales/settings/pipelines/${id}`);
  await textbox(page, 'Name').fill(name);
  await textbox(page, 'Number prefix').fill('D-{year}-');
  await page.getByRole('spinbutton', { name: 'Counter length' }).fill('5');
  await page.getByRole('switch', { name: 'Private' }).click();
  await pick(page, /^Members:/, 'Olivia Owner');
  await pick(page, /^Departments:/, team.name);
  await page.getByRole('switch', { name: 'Members see only their own deals' }).click();
  await textbox(page, 'New stage').fill('Won');
  await button(page, 'Add stage').click();
  await page.getByRole('combobox', { name: 'Probability' }).last().click();
  await page.getByRole('option', { name: 'Won' }).click();
  await textbox(page, 'Stage name').first().fill('Lead in');
  // Offer moves up a place by keyboard, as dnd-kit drags: Space lifts, an arrow moves, Space
  // drops. Each step waits for what the list announces, so dnd-kit has measured the rows.
  await button(page, 'Move Offer').focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('Offer is over Offer.')).toBeAttached();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByText('Offer is over Lead in.')).toBeAttached();
  await page.keyboard.press('Space');
  await expect(page.getByText('Dropped Offer over Lead in.')).toBeAttached();
  await button(page, 'Stage colour').first().click();
  await button(page.getByRole('dialog'), 'Green').click();
  await page.keyboard.press('Escape');
  await expectAccessible(page);
  await save(page, 'Pipeline saved');
  await expect(page.getByRole('navigation', { name: 'breadcrumb' })).toContainText(name);
  await page.reload();
  await expect(textbox(page, 'Name')).toHaveValue(name);
  await expect(page.getByRole('spinbutton', { name: 'Counter length' })).toHaveValue('5');
  await expect(page.getByRole('switch', { name: 'Private' })).toBeChecked();
  await expect(button(page, /^Departments:/)).toContainText(team.name);
  await expectValues(textbox(page, 'Stage name'), ['Offer', 'Lead in', 'Won']);
  await expect(page.getByRole('combobox', { name: 'Probability' }).last()).toHaveText('Won');
  await expect(sales.pipelines.get({ id })).resolves.toMatchObject({
    numberFormat: 'D-{year}-',
    onlyOwnDeals: true,
    stages: [{ id: offer?.id, color: '#10b981' }, {}, {}],
  });
  // A picked member reads by name, not by the initials on the avatar.
  await expect(button(page, /^Members:/)).toHaveAccessibleName(/Olivia Owner/);
  expect(errors).toEqual([]);
});

test('stages and pipelines go when empty, and stay with their deals', async ({
  page,
  sales,
  errors,
}) => {
  const { board, pipeline } = await boardWithDeal(sales);
  const empty = await sales.pipelines.create({ boardId: board.id, name: 'Empty', stages: [] });

  await page.goto(`/sales/settings/pipelines/${pipeline.id}`);
  await button(page, 'Remove Spare').click();
  await save(page, 'Pipeline saved');
  await expectValues(textbox(page, 'Stage name'), ['Open']);
  await textbox(page, 'Name').fill('Typed, not saved');
  await button(page, 'Remove Open').click();
  await save(page, 'the stage has deals');
  expectError(errors, /409/);
  await expect(textbox(page, 'Name')).toHaveValue('Typed, not saved');
  await button(page, 'Discard').click();
  await expectValues(textbox(page, 'Stage name'), ['Open']);
  await confirmed(page, 'Delete pipeline');
  await expect(page.getByText('the pipeline has deals')).toBeVisible();
  expectError(errors, /409/);
  // The hint says what happens to the deals: they stop the delete, they don't go with it.
  const hint = page.getByRole('region', { name: 'Delete pipeline' });

  await expect(hint).not.toContainText('deals go with it');
  await page.goto(`/sales/settings/pipelines/${empty.id}`);
  await confirmed(page, 'Delete pipeline');
  await expect(page).toHaveURL(/\/sales\/settings\/boards$/);
  await expect(page.getByRole('region', { name: board.name }).getByRole('link')).toHaveText([
    'Busy',
  ]);
  expect(errors).toEqual([]);
});

test('labels save at once, and keep what the form holds', async ({ page, sales, errors }) => {
  const { pipeline } = await boardWithDeal(sales);
  const labels = page.getByRole('region', { name: 'Labels' });

  await page.goto(`/sales/settings/pipelines/${pipeline.id}`);
  await textbox(page, 'Name').fill('Typed, not saved');
  await textbox(page, 'Label name').fill('Hot');
  await button(page, 'Add').click();
  await expect(labels).toContainText('Hot');
  await textbox(page, 'Label name').fill('Hot');
  await button(page, 'Add').click();
  await expect(page.getByText('The pipeline has this label already')).toBeVisible();
  expectError(errors, /409/);
  await button(page, 'Remove Hot').click();
  await expect(labels).not.toContainText('Hot');
  await expect(textbox(page, 'Name')).toHaveValue('Typed, not saved');
  expect(errors).toEqual([]);
});

test('a stage’s product places are edited and removed', async ({ page, api, sales, errors }) => {
  const board = await sales.boards.create({ name: `Board ${unique()}` });
  const stages = [{ name: 'Cooking' }];
  const { id } = await sales.pipelines.create({ boardId: board.id, name: 'Orders', stages });
  const [stage] = (await sales.pipelines.get({ id })).stages;
  const title = `${board.name} / Orders / Cooking`;

  const pack = await api.dataFields.create({
    recordType: 'core.product',
    key: `pack${unique()}`,
    label: `Pack ${unique()}`,
    type: 'number',
  });

  await sales.places.save({ stageId: stage?.id ?? '' });
  await page.goto('/sales/settings/places');
  await openRow(page, title);
  await page.getByRole('tab', { name: 'Packages' }).click();
  await page.getByRole('button', { name: /^Package size field:/ }).click();
  await page
    .getByRole('dialog', { name: 'Package size field' })
    .getByPlaceholder('Search')
    .fill(pack.label);
  await page.getByRole('option', { name: pack.label }).click();
  await page.getByRole('tab', { name: 'Slips' }).click();
  await page.getByRole('switch', { name: 'Print slips for deals in this stage' }).click();
  await textbox(page, 'Header').fill('Kitchen');
  await button(page, 'Save').click();
  await expect(page.getByRole('row', { name: title })).toContainText('Prints');
  await openRow(page, title);
  await page.getByRole('tab', { name: 'Packages' }).click();
  await expect(page.getByRole('button', { name: /^Package size field:/ })).toContainText(
    pack.label,
  );
  await page.getByRole('tab', { name: 'Slips' }).click();
  await expect(textbox(page, 'Header')).toHaveValue('Kitchen');
  // Each tab is in the address, so the page's own Delete leads back to the list.
  await button(page, 'Delete').click();
  await button(page, 'Confirm').click();
  await expect(page).toHaveURL(/\/sales\/settings\/places$/);
  await expect(page.getByRole('row', { name: title })).toHaveCount(0);
  expect(errors).toEqual([]);
});
