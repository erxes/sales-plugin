import { expectAccessible, openPanelTab, openRow } from './fixtures.ts';
import {
  expect,
  test,
  money,
  panelOf,
  column,
  headerOf,
  cardOf,
  rowOf,
  openIn,
  settle,
  choose,
  filterBy,
  openDeal,
  dealAction,
} from './deals.ts';

// A deal's side panel in the browser: its product lines and totals, the actions menu, and the
// tabs sales adds to core's contacts. Each change must show in the board and the panel without
// a reload.

test('product lines and totals agree', async ({ page, sales, pipe, goods, errors }) => {
  test.setTimeout(180_000);

  const chair = await goods(`Chair ${pipe.tag}`, 12_345);
  const lamp = await goods(`Lamp ${pipe.tag}`, 5_000);
  const deal = await sales.deals.create({ stageId: pipe.stage('Lead'), name: `Lines ${pipe.tag}` });
  const panel = panelOf(page);

  /** A line's cell, named by the value it shows, then what it is: "3, quantity of Chair". */
  const cell = (what: string, name: string) =>
    panel.getByRole('button', { name: new RegExp(`, ${what} (of|on) ${name}$`) });

  /** The deal's total as the API has it, on the Products tab and on the card. */
  const total = async (amount: number) => {
    await expect
      .poll(() => sales.deals.get({ id: deal.id }))
      .toMatchObject({ totalAmount: amount });
    await expect(
      panel
        .getByRole('term')
        .filter({ hasText: /^Total$/ })
        .locator('xpath=following-sibling::dd[1]'),
    ).toHaveText(money(amount));
    await expect(cardOf(column(page, 'Lead'), deal.name)).toContainText(money(amount));
  };

  /** Types each value into the line's cell in place, as the panel edits it; Enter saves. */
  const edit = async (name: string, fields: Record<string, string>) => {
    for (const [what, value] of Object.entries(fields)) {
      await cell(what, name).click();
      await page.getByRole('dialog').last().getByRole('textbox').fill(value);
      await page.keyboard.press('Enter');
    }
  };

  await openIn(page, pipe.id, 'Board');
  await openDeal(page, deal.name);
  await openPanelTab(panel, 'Products');

  for (const [product, sum] of [
    [chair.name, 12_345],
    [lamp.name, 17_345],
  ] as const) {
    await panel.getByRole('button', { name: 'Add product' }).click();
    await page.getByPlaceholder('Search products').fill(product);
    await expect(page.getByRole('option')).toHaveCount(1);
    await choose(page, new RegExp(product));
    await total(sum);
  }

  await edit(chair.name, { quantity: '3', 'unit price': '100', discount: '10%' });
  await expect(cell('quantity', chair.name)).toHaveText('3');
  await expect(cell('unit price', chair.name)).toHaveText('100');
  await expect(cell('discount', chair.name)).toHaveText('10%');
  await total(27_000 + 5_000);
  await edit(lamp.name, { quantity: '2' });
  await total(27_000 + 10_000);
  await panel.getByRole('button', { name: `${lamp.name} actions` }).click();
  await page.getByRole('option', { name: 'Remove' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: /^(Confirm|Remove)$/ })
    .click();
  await total(27_000);
  await openIn(page, pipe.id, 'Table');
  await expect(rowOf(page, deal.name)).toContainText(money(27_000));

  // A bad number is said and kept out, in lines that pass axe.
  await openDeal(page, deal.name);
  await openPanelTab(panel, 'Products');
  await edit(chair.name, { quantity: '0' });
  await expect(page.getByText('Enter a quantity above 0')).toBeVisible();
  await expect(cell('quantity', chair.name)).toHaveText('3');
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test('archive, restore, copy and delete', async ({ page, sales, pipe, goods, errors }) => {
  const sofa = await goods(`Sofa ${pipe.tag}`, 40_000);
  const [name, stageId, lead] = [`Binned ${pipe.tag}`, pipe.stage('Lead'), column(page, 'Lead')];
  const lines = [{ productId: sofa.id, quantity: 1 }];

  await sales.deals.create({ stageId, name: `Kept ${pipe.tag}`, lines });
  await sales.deals.create({ stageId, name, lines });
  await openIn(page, pipe.id, 'Board');
  await openDeal(page, name);
  await dealAction(page, 'Archive');
  await expect(cardOf(lead, name)).toBeHidden();
  await expect(headerOf(page, 'Lead')).toContainText(money(40_000));
  await dealAction(page, 'Restore');
  await expect(cardOf(lead, name)).toBeVisible();
  await expect(headerOf(page, 'Lead')).toContainText(money(80_000));

  // The copy joins the column and opens on top, as the menu promises.
  await dealAction(page, 'Copy');
  await expect(cardOf(lead, `${name} copy`)).toContainText(money(40_000));
  await expect(panelOf(page).getByRole('button', { name: `${name} copy` })).toBeVisible();

  // Delete asks first: Cancel keeps the copy; confirmed, its panel closes onto the original.
  await dealAction(page, 'Delete');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await dealAction(page, 'Delete');
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: /^(Confirm|Delete)$/ })
    .click();
  await expect(cardOf(lead, `${name} copy`)).toHaveCount(0);
  expect((await sales.deals.list({ pipelineId: pipe.id })).items).toHaveLength(2);
  await expect(panelOf(page).getByRole('button', { name, exact: true })).toBeVisible();

  // The menu passes axe.
  await openDeal(page, `Kept ${pipe.tag}`);
  await panelOf(page).getByRole('button', { name: 'Deal actions' }).click();
  await settle(page);
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test('contacts list their deals and orders', async ({ page, sales, api, pipe, errors }) => {
  const { id: customerId } = await api.customers.create({ firstName: 'Dana', lastName: pipe.tag });
  const { id: companyId } = await api.companies.create({ primaryName: `Initech ${pipe.tag}` });
  const [name, panel] = [`For contacts ${pipe.tag}`, panelOf(page)];

  await sales.deals.create({ stageId: pipe.stage('Lead'), name, customerId, companyId });

  for (const [path, contact] of [
    ['customers', `Dana ${pipe.tag}`],
    ['companies', `Initech ${pipe.tag}`],
  ]) {
    await page.goto(`/contacts/${path ?? ''}`);
    await filterBy(page, 'Search', pipe.tag);
    await openRow(page, contact ?? '');
    await openPanelTab(panel, 'POS orders');
    await expect(panel.getByRole('tabpanel', { name: 'POS orders' })).toContainText('None yet');
    await expectAccessible(page);
    await openPanelTab(panel, 'Deals');
    await expect(panel.getByText(name)).toBeVisible();
    await expectAccessible(page);
  }

  expect(errors).toEqual([]);
});
