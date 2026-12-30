import { expectAccessible } from './fixtures.ts';
import {
  expect,
  test,
  money,
  panelOf,
  column,
  headerOf,
  cardOf,
  cell,
  rowOf,
  records,
  openIn,
  choose,
  pick,
  filterBy,
  openDeal,
} from './deals.ts';

// The deal views in the browser: the board, the table and the timeline, the filter bar, Add deal
// and the side panel's fields. Each change must show in every view without a reload.

test('views and filters show the deals', async ({ page, sales, api, pipe, goods, errors }) => {
  test.setTimeout(180_000);
  const { tag, label } = pipe;
  const desk = await goods(`Desk ${tag}`, 25_050);
  const { id: customerId } = await api.customers.create({ firstName: 'Cora', lastName: tag });
  const [hot, offer, { userId }] = [`Hot ${tag}`, `Offered ${tag}`, await sales.me()];
  const lines = [{ productId: desk.id, quantity: 3 }];
  const closeDate = new Date(Date.now() + 7 * 86_400_000);
  const more = { lines, customerId, closeDate, assignedUserIds: [userId], labelIds: [label.id] };
  const { id } = await sales.deals.create({ stageId: pipe.stage('Lead'), name: hot, ...more });
  const { totalAmount } = await sales.deals.get({ id });
  const breadcrumb = page.getByRole('navigation', { name: 'breadcrumb' });

  await sales.deals.create({ stageId: pipe.stage('Offer'), name: offer });
  await openIn(page, pipe.id, 'Table');
  await expect(rowOf(page, hot).getByRole('cell', { name: money(totalAmount) })).toBeVisible();
  await records(page, 2);
  await expectAccessible(page);

  // Each filter from the whole pipeline: the breadcrumb's link carries none.
  for (const [field, value, shown, hidden] of [
    ['Search', 'Offered', offer, hot],
    ['Stage', 'Offer', offer, hot],
    ['Labels', label.name, hot, offer],
    ['Assignees', 'Me', hot, offer],
  ]) {
    await breadcrumb.getByRole('link', { name: pipe.name }).click();
    await records(page, 2);
    await filterBy(page, field ?? '', value ?? '');
    await expect(cell(page, shown ?? '')).toBeVisible();
    await expect(cell(page, hidden ?? '')).toBeHidden();
    await records(page, 1);
  }

  await expectAccessible(page);
  await breadcrumb.getByRole('link', { name: pipe.name }).click();
  await openIn(page, pipe.id, 'Board');
  await expect(cardOf(column(page, 'Lead'), hot)).toContainText(money(totalAmount));
  await expect(column(page, 'Lead')).toContainText(`Cora ${tag}`);
  await expect(headerOf(page, 'Lead')).toContainText(money(totalAmount));
  await expectAccessible(page);
  await openIn(page, pipe.id, 'Timeline');
  await expect(page.getByText(hot)).toBeVisible();
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test('Add deal from a column and the table', async ({ page, sales, api, pipe, errors }) => {
  const { tag } = pipe;
  const { id: customerId } = await api.customers.create({ firstName: 'Nina', lastName: tag });
  const [panel, name] = [panelOf(page), panelOf(page).getByRole('textbox', { name: 'Name' })];

  const create = async (deal: string) => {
    await name.fill(deal);
    await panel.getByRole('button', { name: 'Create deal' }).click();
    await expect(panel.getByRole('button', { name: 'Deal actions' })).toBeVisible();
    await panel.getByRole('button', { name: 'Close', exact: true }).click();
  };

  await openIn(page, pipe.id, 'Board');
  await page.getByRole('button', { name: 'Add a deal to Offer' }).click();
  await create(`From column ${tag}`);
  await expect(cardOf(column(page, 'Offer'), `From column ${tag}`)).toBeVisible();

  // A missing name is said under the field; typed text survives picking a customer.
  await openIn(page, pipe.id, 'Table');
  await page.getByRole('button', { name: 'Add deal' }).first().click();
  await panel.getByRole('button', { name: 'Create deal' }).click();
  await expect(panel.getByText('A name is needed')).toBeVisible();
  await name.fill(`From table ${tag}`);
  await panel.getByRole('button', { name: 'Add customer' }).click();
  await pick(page, `Nina ${tag}`);
  await expect(name).toHaveValue(`From table ${tag}`);
  await expect(panel).toContainText(`Nina ${tag}`);
  await expectAccessible(page);
  await create(`From table ${tag}`);
  await expect(rowOf(page, `From table ${tag}`)).toContainText(`Nina ${tag}`);
  const { items } = await sales.deals.list({ pipelineId: pipe.id, customerIds: [customerId] });

  expect(items).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('the panel edits and moves a deal', async ({ page, sales, api, pipe, errors }) => {
  test.setTimeout(180_000);
  const { tag, label } = pipe;
  const company = await api.companies.create({ primaryName: `Globex ${tag}` });
  const deal = await sales.deals.create({ stageId: pipe.stage('Lead'), name: `Edit me ${tag}` });
  const [renamed, panel] = [`Renamed ${tag}`, panelOf(page)];
  const button = (name: string | RegExp) => panel.getByRole('button', { name });

  await openIn(page, pipe.id, 'Board');
  await openDeal(page, deal.name);
  await button(deal.name).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Name' }).fill(renamed);
  await page.keyboard.press('Enter');
  await expect(cardOf(column(page, 'Lead'), renamed)).toBeVisible();
  await button(/^Show \d+ empty fields/)
    .first()
    .click();
  await button('Priority').click();
  await choose(page, 'High');
  await button('Add assignee').click();
  await pick(page, 'Olivia Owner');
  await page.keyboard.press('Escape');
  await button('Add company').click();
  await expectAccessible(page); // an open picker is a dialog, named for what it picks
  await pick(page, company.primaryName);
  await expect(column(page, 'Lead')).toContainText(company.primaryName);
  await button('Add labels').click();
  await choose(page, label.name);
  await page.keyboard.press('Escape');
  await expect(cardOf(column(page, 'Lead'), renamed)).toContainText(label.name);
  await button(/^Close date/).click();
  await page.getByRole('gridcell', { name: '28' }).first().click();
  await button('Add description').click();
  await panel.getByLabel('Description').click();
  await page.keyboard.type('Needs a quote');
  await panel.getByRole('heading', { name: 'General' }).click();
  const quote = { name: renamed, priority: 'high', companyId: company.id, labelIds: [label.id] };
  const saved = { ...quote, assignedUserIds: [expect.any(String)], closeDate: expect.any(Date) };

  await expect.poll(() => sales.deals.get({ id: deal.id })).toMatchObject(saved);

  await button('Stage: Lead').click();
  await choose(page, 'Won');
  await expect(button('Stage: Won')).toBeVisible();
  await expect(cardOf(column(page, 'Won'), renamed)).toBeVisible();
  await expectAccessible(page);
  await button('Close').first().click();
  await openIn(page, pipe.id, 'Table');
  await expect(rowOf(page, renamed).getByRole('cell', { name: 'Won' })).toBeVisible();
  await expect(rowOf(page, renamed)).toContainText(company.primaryName);
  expect(errors).toEqual([]);
});
