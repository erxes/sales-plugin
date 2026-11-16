import type { Locator, Page } from '@playwright/test';
import { expect, expectAccessible, openPanelTab, test, unique } from './fixtures.ts';

/** Drags `from` onto `to` the way a pointer does: dnd-kit starts after a few pixels. */
const drag = async (page: Page, from: Locator, to: Locator) => {
  const start = await from.boundingBox();
  const end = await to.boundingBox();

  if (!start || !end) throw new Error('nothing to drag');

  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2 + 10, start.y + start.height / 2, { steps: 4 });
  await page.mouse.move(end.x + end.width / 2, end.y + 60, { steps: 12 });
  await page.mouse.up();
};

/** Picks the deals' view in core's Display menu; the browser remembers it. */
const showAs = async (page: Page, view: 'Board' | 'Table') => {
  await page.getByRole('button', { name: 'Display' }).click();
  await page.getByRole('button', { name: view, exact: true }).click();
  await page.keyboard.press('Escape');
};

test('a board and pipeline are set up in settings', async ({ page, errors }) => {
  const board = `Board ${unique()}`;

  await page.goto('/sales/settings/boards');
  await page.getByRole('button', { name: 'Add board' }).click();
  await page.getByLabel('Name').fill(board);
  await page.getByRole('button', { name: 'Save' }).click();

  const section = page.getByRole('region', { name: board });

  await section.getByRole('button', { name: 'Add pipeline' }).click();
  await page.getByLabel('Name').fill('Retail');
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page).toHaveURL(/\/sales\/settings\/pipelines\//);
  await page.getByRole('button', { name: 'Add stage' }).click();
  await page.getByLabel('Stage name').last().fill('Offer');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByLabel('Stage name')).toHaveCount(3);
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test('a deal is added, edited and dragged to the next stage', async ({ page, sales, errors }) => {
  const board = await sales.boards.create({ name: `Board ${unique()}` });

  const pipeline = await sales.pipelines.create({
    boardId: board.id,
    name: 'Wholesale',
    stages: [{ name: 'Lead' }, { name: 'Offer' }, { name: 'Won', probability: 'won' }],
  });

  const name = `Deal ${unique()}`;

  await page.goto(`/sales/deals/${pipeline.id}`);
  await showAs(page, 'Board');
  await expect(page.getByRole('region', { name: 'Lead' })).toBeVisible();
  await expectAccessible(page);

  // A new deal is a draft in core's side panel; saved, the deal takes its place.
  await page.getByRole('button', { name: 'Add deal' }).click();

  const panel = page.locator('[data-record-side-panel]');

  await panel.getByRole('textbox', { name: 'Name' }).fill(name);
  await panel.getByRole('button', { name: 'Create' }).click();
  await expect(panel.getByLabel('Name')).toHaveValue(name);
  // The saved deal replaces the draft, and with it the editor: type once it has its actions.
  await expect(panel.getByRole('button', { name: 'Deal actions' })).toBeVisible();
  await panel.getByLabel('Description').click();
  await page.keyboard.type('Two pallets');
  await expect(panel.getByLabel('Description')).toContainText('Two pallets');

  // Leaving the description saves it, once the editor has reported the typing.
  await expect
    .poll(async () => {
      await panel.getByRole('heading', { name: 'General' }).click();

      const { items } = await sales.deals.list({ pipelineId: pipeline.id, search: name });

      return items[0]?.description;
    })
    .toBe('<p>Two pallets</p>');
  await openPanelTab(panel, 'Checklists');
  await panel.getByRole('textbox', { name: 'New checklist' }).fill('Paperwork');
  await panel.getByRole('textbox', { name: 'New checklist' }).press('Enter');
  await expect(panel.getByText('Paperwork')).toBeVisible();
  await expectAccessible(page);
  await panel.getByRole('button', { name: 'Close' }).click();

  const card = page.getByRole('region', { name: 'Lead' }).getByRole('button', { name });

  await drag(page, card, page.getByRole('region', { name: 'Offer' }));
  await expect(
    page.getByRole('region', { name: 'Offer' }).getByRole('button', { name }),
  ).toBeVisible();

  const { items } = await sales.deals.list({ pipelineId: pipeline.id, search: name });

  const [stage] = (await sales.pipelines.get({ id: pipeline.id })).stages.filter(
    (one) => one.name === 'Offer',
  );

  expect(items).toMatchObject([{ name, description: '<p>Two pallets</p>', stageId: stage?.id }]);
  expect(errors).toEqual([]);
});

test('the list view shows the pipeline deals', async ({ page, sales, errors }) => {
  const board = await sales.boards.create({ name: `Board ${unique()}` });

  const pipeline = await sales.pipelines.create({
    boardId: board.id,
    name: 'Projects',
    stages: [{ name: 'Open' }],
  });

  const [open] = (await sales.pipelines.get({ id: pipeline.id })).stages;
  const name = `Listed ${unique()}`;

  await sales.deals.create({ stageId: open?.id ?? '', name });
  await page.goto(`/sales/deals/${pipeline.id}`);
  await showAs(page, 'Table');
  await expect(page.getByRole('cell', { name })).toBeVisible();
  await expectAccessible(page);
  expect(errors).toEqual([]);
});
