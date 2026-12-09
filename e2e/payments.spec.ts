import type { Page } from '@playwright/test';
import { type coreClient, expectAccessible, test, unique } from './fixtures.ts';
import { expect, openTab } from './settings.ts';

// The Payments card on a POS and on a pipeline: core's gateways it offers, in order, and the
// eBarimt config its receipts come from, each saved as it is clicked.

type Api = ReturnType<typeof coreClient>;

/**
 * Finds a test record by name, or creates it once and keeps it across runs. The light and dark
 * projects run at once, so both can miss it and create it: the one that loses, refused for the
 * taken name, reads the winner's.
 */
const findOrCreate = async <T>(find: () => Promise<T | undefined>, create: () => Promise<T>) => {
  const found = await find();

  if (found) return found;

  try {
    return await create();
  } catch (error) {
    const created = await find();

    if (created) return created;

    throw error;
  }
};

/** A test gateway in core by name. */
const gatewayNamed = async (api: Api, name: string) =>
  findOrCreate(
    async () => (await api.payments.gateways()).data.find((gateway) => gateway.name === name),
    async () => api.integrations.connect({ key: 'test', name, keys: {} }),
  );

/** An eBarimt config in core by name; never the default. */
const ebarimtNamed = async (api: Api, name: string) =>
  findOrCreate(
    async () => (await api.ebarimt.configs()).data.find((config) => config.name === name),
    async () =>
      api.ebarimt.createConfig({
        name,
        posApiUrl: 'http://127.0.0.1:7080',
        companyName: 'E2E Branch LLC',
        merchantTin: '12345678901',
        districtCode: '0101',
        classificationCode: '1234567',
        hasVat: true,
        hasCityTax: false,
        isDefault: false,
      }),
  );

/** Ticks B, then A, and picks the config, on the card the page shows. */
const pickOnCard = async (page: Page) => {
  const card = page.getByRole('region', { name: 'Payments' });

  await card.getByRole('checkbox', { name: 'E2E gateway B' }).click();
  await card.getByRole('checkbox', { name: 'E2E gateway A' }).click();
  await card.getByRole('combobox', { name: 'eBarimt' }).click();
  await page.getByRole('option', { name: 'E2E branch receipts' }).click();

  return card;
};

test("a POS's payments card saves its gateways in order and its eBarimt config", async ({
  page,
  api,
  sales,
  errors,
}) => {
  const first = await gatewayNamed(api, 'E2E gateway A');
  const second = await gatewayNamed(api, 'E2E gateway B');
  const config = await ebarimtNamed(api, 'E2E branch receipts');
  const pos = await sales.pos.create({ name: `Till ${unique()}` });

  await page.goto(`/sales/settings/pos/${pos.id}`);
  await openTab(page, 'Payments');
  await expect(page.getByText('None picked: the organisation’s default gateway.')).toBeVisible();

  const card = await pickOnCard(page);

  await expectAccessible(page);
  await expect
    .poll(() => sales.pos.get({ id: pos.id }))
    .toMatchObject({ paymentGatewayIds: [second.id, first.id], ebarimtId: config.id });

  // Ticking moved no row; only the arrows change the order.
  await card.getByRole('button', { name: 'Move E2E gateway A up' }).click();
  await expect
    .poll(() => sales.pos.get({ id: pos.id }))
    .toMatchObject({ paymentGatewayIds: [first.id, second.id] });

  // The open tab is in the address, so the reload shows the card as saved.
  await page.reload();
  await expect(card.getByRole('checkbox', { name: 'E2E gateway B' })).toBeChecked();
  await expect(card.getByRole('combobox', { name: 'eBarimt' })).toContainText(
    'E2E branch receipts',
  );
  await expect(
    card.getByRole('link', { name: 'Manage in Settings › Integrations' }),
  ).toHaveAttribute('href', '/settings/integrations');
  expect(errors).toEqual([]);
});

test("a pipeline's payments card saves beside its form, keeping what is typed", async ({
  page,
  api,
  sales,
  errors,
}) => {
  const first = await gatewayNamed(api, 'E2E gateway A');
  const second = await gatewayNamed(api, 'E2E gateway B');
  const config = await ebarimtNamed(api, 'E2E branch receipts');
  const board = await sales.boards.create({ name: `Board ${unique()}` });
  const pipeline = await sales.pipelines.create({ boardId: board.id, name: 'Retail' });

  await page.goto(`/sales/settings/pipelines/${pipeline.id}`);
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Retail renamed');
  await pickOnCard(page);
  await expectAccessible(page);
  await expect
    .poll(() => sales.pipelines.get({ id: pipeline.id }))
    .toMatchObject({ paymentGatewayIds: [second.id, first.id], ebarimtId: config.id });

  // The card's saves leave the form's unsaved name alone.
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Retail renamed',
  );
  expect(errors).toEqual([]);
});
