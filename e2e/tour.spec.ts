import type { Page } from '@playwright/test';
import { expect, expectAccessible, test, unique } from './fixtures.ts';

// Every page of the plugin, empty and with records, in both themes: each loads with no
// error, warning or failed request, and passes axe.

/** Opens `path` once its requests settle, and checks it with axe. */
const visit = async (page: Page, path: string) => {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await expectAccessible(page);
};

test('the deal pages load, empty and with deals', async ({ page, sales, errors }) => {
  const board = await sales.boards.create({ name: `Board ${unique()}` });
  const empty = await sales.pipelines.create({ boardId: board.id, name: 'Empty', stages: [] });

  const pipeline = await sales.pipelines.create({
    boardId: board.id,
    name: 'Retail',
    stages: [{ name: 'Lead' }, { name: 'Won', probability: 'won' }],
  });

  const [lead] = (await sales.pipelines.get({ id: pipeline.id })).stages;
  const deal = await sales.deals.create({ stageId: lead?.id ?? '', name: `Deal ${unique()}` });

  for (const path of [
    '/sales/deals',
    `/sales/deals/${empty.id}`,
    `/sales/deals/${pipeline.id}`,
    `/sales/deal/${deal.id}`,
  ]) {
    await visit(page, path);
  }

  expect(errors).toEqual([]);
});

test('the settings pages load, lists and blank forms', async ({ page, sales, errors }) => {
  // A page at a time, each checked with axe.
  test.setTimeout(240_000);

  const board = await sales.boards.create({ name: `Board ${unique()}` });

  const pipeline = await sales.pipelines.create({
    boardId: board.id,
    name: 'Retail',
    stages: [{ name: 'Lead' }],
  });

  const pos = await sales.pos.create({ name: `Till ${unique()}` });

  for (const path of [
    '/sales/settings/boards',
    `/sales/settings/pipelines/${pipeline.id}`,
    '/sales/settings/pos',
    `/sales/settings/pos/${pos.id}`,
    '/sales/settings/places',
    '/sales/settings/places/new',
    '/sales/settings/ebarimt/general',
    '/sales/settings/ebarimt/stages',
    '/sales/settings/ebarimt/stages/new',
    '/sales/settings/ebarimt/rules',
    '/sales/settings/ebarimt/rules/new',
    '/sales/settings/ebarimt/groups',
    '/sales/settings/ebarimt/groups/new',
    '/sales/settings/erkhet/general',
    '/sales/settings/erkhet/stages',
    '/sales/settings/erkhet/stages/new',
    '/sales/settings/erkhet/pos',
    '/sales/settings/erkhet/pos/new',
  ]) {
    await visit(page, path);
  }

  expect(errors).toEqual([]);
});

test('the POS pages load, before and after a sale', async ({ page, sales, pluginURL, errors }) => {
  // A page at a time, each checked with axe.
  test.setTimeout(240_000);

  const pos = await sales.pos.create({ name: `Cafe ${unique()}` });
  const reports = ['orders', 'covers', 'products', 'lines', 'summary', 'buyers'];

  for (const report of reports) await visit(page, `/sales/pos/${pos.id}/${report}`);

  const now = new Date().toISOString();

  const push = async (path: string, data: unknown) => {
    const response = await page.request.post(`${pluginURL}/pos-client${path}`, {
      headers: { authorization: `Bearer ${pos.token}` },
      data,
    });

    expect(response.ok(), await response.text()).toBe(true);
  };

  await push('/orders', {
    orders: [
      {
        id: `client-${unique()}`,
        number: `T-${unique()}`,
        status: 'complete',
        type: 'eat',
        createdAt: now,
        paidAt: now,
        cashAmount: 500_000,
        lines: [{ productId: 'e2e-latte', name: 'Latte', quantity: 2, unitPrice: 250_000 }],
      },
    ],
  });
  await push('/covers', {
    id: `cover-${unique()}`,
    status: 'confirm',
    beginAt: new Date(Date.now() - 3_600_000).toISOString(),
    endAt: now,
    details: [{ paidType: 'cash', paidSummary: [] }],
  });

  for (const report of reports) await visit(page, `/sales/pos/${pos.id}/${report}`);

  const [order] = (await sales.posOrders.list({ posId: pos.id })).items;
  const [cover] = (await sales.posCovers.list({ posId: pos.id })).items;

  await visit(page, `/sales/pos/order/${order?.id ?? ''}`);
  await visit(page, `/sales/pos/cover/${cover?.id ?? ''}`);
  expect(errors).toEqual([]);
});

test('the eBarimt and Erkhet pages load', async ({ page, errors }) => {
  for (const path of [
    '/sales/ebarimt/receipts',
    '/sales/erkhet/history',
    '/sales/erkhet/remainders',
  ]) {
    await visit(page, path);
  }

  expect(errors).toEqual([]);
});
