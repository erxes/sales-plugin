import type { Locator, Page } from '@playwright/test';
import { expect as baseExpect, test as base, unique } from './fixtures.ts';

// The deal specs' fixtures and steps: a fresh pipeline per test, and the clicks the board, the
// table, the side panel and core's pickers take.

export const expect = baseExpect.configure({ timeout: 20_000 });

const RED = '#b00000';

type Named = { id: string; name: string };

type Pipe = Named & { tag: string; label: Named; stage: (name: string) => string };

/**
 * A fresh pipeline (Lead, Offer, Won) with a label, and a tag that names its records; `goods`
 * makes a product in core's catalog.
 */
export const test = base.extend<{
  pipe: Pipe;
  goods: (name: string, price: number) => Promise<Named>;
}>({
  pipe: async ({ sales }, use) => {
    const tag = unique();
    const { id: boardId } = await sales.boards.create({ name: `Board ${tag}` });
    const stages = ['Lead', 'Offer', 'Won'].map((name) => ({ name }));
    const { id, name } = await sales.pipelines.create({ boardId, name: `Pipe ${tag}`, stages });
    const saved = (await sales.pipelines.get({ id })).stages;

    const label = await sales.labels.create({ pipelineId: id, name: `Hot ${tag}`, color: RED });

    const stage = (named: string) => saved.find((one) => one.name === named)?.id ?? '';

    await use({ id, name, tag, label, stage });
  },
  goods: async ({ api }, use) => {
    await use((name, price) => api.products.create({ kind: 'goods', name, price }));
  },
});

/** An amount in the smallest unit as the UI shows it: the organisation's currency is MNT. */
export const money = (amount: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'MNT' }).format(amount / 100);

export const panelOf = (page: Page) => page.locator('[data-record-side-panel]');
export const column = (page: Page, stage: string) => page.getByRole('region', { name: stage });

/** A stage column's header: its name, its deal count and its amount. */
export const headerOf = (page: Page, stage: string) => column(page, stage).locator('header');

export const cardOf = (within: Page | Locator, name: string) =>
  within.getByRole('button', { name });

export const cell = (page: Page, name: string) => page.getByRole('cell', { name, exact: true });

export const rowOf = (page: Page, name: string) =>
  page.getByRole('row').filter({ has: cell(page, name) });

export const records = (page: Page, count: number) =>
  expect(page.getByText(`${String(count)} record${count === 1 ? '' : 's'}`)).toBeVisible();

/** Shows the pipeline in a view of core's Display menu. */
export const openIn = async (
  page: Page,
  pipelineId: string,
  view: 'Board' | 'Table' | 'Timeline',
) => {
  if (!page.url().includes(pipelineId)) await page.goto(`/sales/deals/${pipelineId}`);
  await page.getByRole('button', { name: 'Display' }).click();
  await page.getByRole('button', { name: view, exact: true }).click();
  await page.keyboard.press('Escape');
};

/** Waits for popovers to finish opening: a click on an option still sliding in can be lost. */
export const settle = (page: Page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (one) => one.playState !== 'running' || one.effect?.getTiming().iterations === Infinity,
      ),
  );

export const choose = async (page: Page, name: string | RegExp, exact = false) => {
  await settle(page);
  await page.getByRole('option', { name, exact }).click();
};

/** Types `option` in the open picker's search box and picks it once the list narrows to it. */
export const pick = async (page: Page, option: string) => {
  await settle(page);
  await page.getByRole('combobox', { expanded: true }).last().fill(option);
  const others = page.getByRole('option').filter({ hasNotText: option });

  await expect(others.filter({ hasNotText: /^No \w+$/ })).toHaveCount(0);
  await choose(page, option);
};

/** Narrows the list in core's filter bar: `Search` takes text, a field one of its options. */
export const filterBy = async (page: Page, field: string, value: string) => {
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await choose(page, field);

  if (field === 'Search') await page.getByRole('textbox', { name: 'Search' }).fill(value);
  else await choose(page, value, true);
  await page.keyboard.press('Escape');
};

export const openDeal = async (page: Page, name: string) => {
  await page.getByText(name, { exact: true }).first().click();
  await expect(panelOf(page).getByRole('button', { name: 'Deal actions' })).toBeVisible();
};

export const dealAction = async (page: Page, action: string) => {
  await panelOf(page).getByRole('button', { name: 'Deal actions' }).click();
  await choose(page, action, true);
};
