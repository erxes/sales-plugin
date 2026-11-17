import type { Locator, Page } from '@playwright/test';
import { expect, expectAccessible, openPanelTab, test, unique } from './fixtures.ts';

const boxOf = async (locator: Locator) => {
  const box = await locator.boundingBox();

  if (!box) throw new Error('not on screen');

  return { ...box, middle: box.y + box.height / 2 };
};

/** Drags `from` the way a pointer does and lets go at `x`, `y`: dnd-kit starts after a few pixels. */
const drag = async (page: Page, from: Locator, x: number, y: number) => {
  const start = await boxOf(from);

  await page.mouse.move(start.x + start.width / 2, start.middle);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2 + 10, start.middle, { steps: 4 });
  await page.mouse.move(x, y, { steps: 12 });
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
  // The whole board flow with two axe runs: on CI's shared runner it takes about 30 s.
  test.setTimeout(60_000);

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
  const offer = await boxOf(page.getByRole('region', { name: 'Offer' }));

  // The card lands at once; the API has the deal there once the move answers.
  const moved = page.waitForResponse(
    (response) => response.url().endsWith('/deals/move') && response.request().method() === 'POST',
  );

  await drag(page, card, offer.x + offer.width / 2, offer.y + 60);
  expect((await moved).ok()).toBe(true);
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

test('a dragged card lands where the pointer lets go', async ({ page, sales, errors }) => {
  const board = await sales.boards.create({ name: `Board ${unique()}` });

  const pipeline = await sales.pipelines.create({
    boardId: board.id,
    name: 'Orders',
    stages: [{ name: 'New' }, { name: 'Offer' }, { name: 'Later' }],
  });

  const [first, offer, later] = (await sales.pipelines.get({ id: pipeline.id })).stages;
  const tag = unique();

  await sales.deals.create({ stageId: first?.id ?? '', name: `A1 ${tag}` });

  for (const name of ['B1', 'B2', 'B3']) {
    await sales.deals.create({ stageId: offer?.id ?? '', name: `${name} ${tag}` });
  }

  const saved = async (stageId: string | undefined) =>
    (await sales.deals.list({ pipelineId: pipeline.id, stageId })).items.map((deal) =>
      deal.name.replace(` ${tag}`, ''),
    );

  const cardOf = (name: string) => page.getByRole('button', { name: `${name} ${tag}` });

  await page.goto(`/sales/deals/${pipeline.id}`);
  await showAs(page, 'Board');

  // Between two cards of another column.
  const column = await boxOf(page.getByRole('region', { name: 'Offer' }));
  const [b2, b3] = [await boxOf(cardOf('B2')), await boxOf(cardOf('B3'))];

  await drag(page, cardOf('A1'), column.x + column.width / 2, (b2.middle + b3.middle) / 2);
  await expect.poll(() => saved(offer?.id)).toEqual(['B1', 'B2', 'A1', 'B3']);

  // Just inside an empty column's edge.
  const empty = await boxOf(page.getByRole('region', { name: 'Later' }));

  await drag(page, cardOf('B1'), empty.x + 16, empty.middle);
  await expect.poll(() => saved(later?.id)).toEqual(['B1']);

  // Up its own column, above the first card.
  await drag(page, cardOf('B3'), column.x + column.width / 2, (await boxOf(cardOf('B2'))).y - 4);
  await expect.poll(() => saved(offer?.id)).toEqual(['B3', 'B2', 'A1']);

  await page.reload();

  const shown = page.getByRole('region', { name: 'Offer' }).getByRole('button', { name: tag });

  await expect(shown).toHaveText([/B3/, /B2/, /A1/]);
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
