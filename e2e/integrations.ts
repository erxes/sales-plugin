import type { Page } from '@playwright/test';
import type { Client } from '@sales/api';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { startErkhet } from '../api/src/test/fake-erkhet.ts';
import { startPosApi } from '../api/src/test/fake-posapi.ts';
import {
  type coreClient,
  expect as baseExpect,
  expectAccessible,
  test as base,
  unique,
} from './fixtures.ts';

// What the eBarimt, Erkhet and automation specs share. eBarimt's and Erkhet's settings are the
// organisation's, and the light and dark projects run at once in their own workers: a lock in
// the temp folder lets one test at a time, across workers, point them at its own fakes.

/** The shared stack answers slowly while other specs run on it. */
export const expect = baseExpect.configure({ timeout: 15_000 });

/** How long a page may take to load the plugin's remote on the shared stack. */
export const LOADED = { timeout: 20_000 };

const LOCK = join(tmpdir(), 'sales-e2e-integrations.lock');

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
};

/** Takes the lock, waiting while a live worker holds it; a dead worker's lock is taken over. */
const lock = async () => {
  for (;;) {
    try {
      await mkdir(LOCK);
      await writeFile(join(LOCK, 'pid'), String(process.pid));

      return;
    } catch {
      const holder = Number(await readFile(join(LOCK, 'pid'), 'utf8').catch(() => '0'));

      if (holder && !alive(holder)) await rm(LOCK, { recursive: true, force: true });
      else await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
};

type Fakes = {
  posApi: Awaited<ReturnType<typeof startPosApi>>;
  erkhet: Awaited<ReturnType<typeof startErkhet>>;
};

/**
 * `fakes`: this test's PosAPI and Erkhet, holding the lock while it runs. `fakesHost` names this
 * host as the plugin's container sees it: Docker Desktop's name unless the config sets it.
 */
export const test = base.extend<{ fakesHost: string; fakes: Fakes }>({
  fakesHost: ['host.docker.internal', { option: true }],
  fakes: [
    async ({ fakesHost }, use) => {
      await lock();

      const posApi = await startPosApi(fakesHost);
      const erkhet = await startErkhet(fakesHost);

      try {
        await use({ posApi, erkhet });
      } finally {
        await posApi.close();
        await erkhet.close();
        await rm(LOCK, { recursive: true, force: true });
      }
    },
    // Waiting for the lock: the other theme's test, and those queued before it.
    { timeout: 400_000 },
  ],
});

/**
 * Core's default eBarimt config pointed at this test's PosAPI (one config, kept across runs), and
 * sales looking companies up there. POS and pipelines that pick none issue through it.
 */
export const ebarimtOn = async (
  api: ReturnType<typeof coreClient>,
  sales: Client,
  posApi: Fakes['posApi'],
) => {
  const fields = {
    name: 'E2E PosAPI',
    posApiUrl: posApi.url,
    companyName: 'E2E Shop LLC',
    merchantTin: '12345678901',
    districtCode: '0101',
    classificationCode: '1234567',
    hasVat: true,
    vatPercent: 10,
    hasCityTax: false,
    cityTaxPercent: 0,
    isDefault: true,
    status: 'active' as const,
  };

  const existing = (await api.ebarimt.configs()).data.find((config) => config.name === fields.name);

  const config = existing
    ? await api.ebarimt.updateConfig({ id: existing.id, ...fields })
    : await api.ebarimt.createConfig(fields);

  await sales.ebarimt.saveSettings({ checkTaxpayerUrl: posApi.checkTaxpayerUrl });

  return config;
};

/** The organisation's Erkhet settings, pointed at this test's Erkhet. */
export const erkhetOn = (sales: Client, erkhet: Fakes['erkhet']) =>
  sales.erkhet.saveSettings({
    url: erkhet.url,
    apiKey: 'e2e-key',
    apiSecret: 'e2e-secret',
    apiToken: 'e2e-token',
    userEmail: 'accountant@e2e.test',
  });

/** eBarimt and Erkhet take MNT only, and a sale takes the organisation's currency. */
export const expectMnt = async (api: ReturnType<typeof coreClient>) => {
  const { currency } = await api.organizations.current();

  expect(currency, 'the e2e organisation must use MNT for eBarimt and Erkhet to take a sale').toBe(
    'MNT',
  );
};

/** Clicks Save (or what `click` does) and checks the save `pattern` names went through. */
export const saved = async (page: Page, pattern: RegExp, click: () => Promise<void>) => {
  const answer = page.waitForResponse(
    (response) => pattern.test(response.url()) && response.request().method() === 'POST',
  );

  await click();
  expect((await answer).ok()).toBe(true);
};

/** A board with one pipeline whose stages are `names`; `stage` finds one by name. */
export const pipelineWith = async (sales: Client, names: string[]) => {
  const board = await sales.boards.create({ name: `Board ${unique()}` });

  const pipeline = await sales.pipelines.create({
    boardId: board.id,
    name: 'Retail',
    stages: names.map((name) => ({ name })),
  });

  const { stages } = await sales.pipelines.get({ id: pipeline.id });

  return { board, pipeline, stage: (name: string) => stages.find((one) => one.name === name) };
};

/** A product of core's catalog with a code, as receipts and Erkhet read it. */
export const productIn = (api: ReturnType<typeof coreClient>, name: string) =>
  api.products.create({
    kind: 'goods',
    name: `${name} ${unique()}`,
    code: `P${unique()}`,
    price: 1000,
  });

/** Picks `name` in one of the plugin's pickers, its button named "<label>: …". */
export const pick = async (page: Page, label: string, search: string, name: string) => {
  await page.getByRole('button', { name: new RegExp(`^${label}:`) }).click();
  await page.getByPlaceholder('Search').fill(search);
  await page.getByRole('option', { name }).click();

  // A single picker closes on its pick; a multiple one on Escape.
  if (await page.getByPlaceholder('Search').isVisible()) await page.keyboard.press('Escape');

  await expect(page.getByPlaceholder('Search')).toHaveCount(0);
};

/** Opens a settings list's row by its name. */
export const openSettingsRow = (page: Page, title: string) =>
  page.getByRole('cell', { name: title, exact: true }).getByText(title).click();

/** Deletes a settings list's row through its menu and the confirmation. */
export const removeRow = async (page: Page, title: string) => {
  await page.getByRole('button', { name: `${title} actions` }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('cell', { name: title, exact: true })).toBeHidden();
};

const PushAnswer = z.object({ orders: z.array(z.object({ id: z.string() })) });

/** A receipt the POS hub issued at its shop's PosAPI, as it pushes it with the order. */
export const tillReceipt = (fields: Record<string, unknown>) => ({
  id: `till-${unique()}`,
  kind: 'put',
  type: 'B2C_RECEIPT',
  totalAmount: 500_000,
  totalVat: 45_455,
  totalCityTax: 0,
  ...fields,
});

/**
 * Sends what the POS hub sends for one paid order, signed with its POS's token: 2 × 2,500 MNT, with
 * the eBarimt receipts the hub issued for it.
 */
export const paidOrder = async (
  page: Page,
  pluginURL: string,
  pos: { token: string },
  { number, receipts }: { number: string; receipts: Record<string, unknown>[] },
) => {
  const now = new Date().toISOString();

  const response = await page.request.post(`${pluginURL}/pos-client/orders`, {
    headers: { authorization: `Bearer ${pos.token}` },
    data: {
      orders: [
        {
          id: `client-${unique()}`,
          number,
          status: 'complete',
          type: 'eat',
          createdAt: now,
          paidAt: now,
          cashAmount: 500_000,
          lines: [{ productId: 'e2e-latte', name: 'Latte', quantity: 2, unitPrice: 250_000 }],
          receipts,
        },
      ],
    },
  });

  expect(response.ok(), await response.text()).toBe(true);

  const { orders } = PushAnswer.parse(await response.json());

  return orders[0]?.id ?? '';
};

/**
 * A deal of 2 × 2,500 MNT, numbered `<prefix>1` by its own pipeline, moved into the stage that issues
 * its eBarimt receipt.
 */
export const paidDeal = async (api: ReturnType<typeof coreClient>, sales: Client) => {
  const prefix = `E2E-${unique()}-`;
  const board = await sales.boards.create({ name: `Board ${unique()}` });

  const pipeline = await sales.pipelines.create({
    boardId: board.id,
    name: 'Retail',
    numberFormat: prefix,
    stages: [{ name: 'New' }, { name: 'Paid' }],
  });

  const { stages } = await sales.pipelines.get({ id: pipeline.id });
  const [open, paid] = stages;
  const product = await productIn(api, 'Desk');

  await sales.ebarimt.saveStageConfig({
    stageId: paid?.id ?? '',
    kind: 'put',
    title: `Paid ${prefix}`,
  });

  const deal = await sales.deals.create({
    stageId: open?.id ?? '',
    name: `Desk ${unique()}`,
    lines: [{ productId: product.id, quantity: 2, unitPrice: 250_000 }],
  });

  await sales.deals.move({ id: deal.id, stageId: paid?.id ?? '' });

  return { id: deal.id, number: `${prefix}1` };
};

/** The deal's or POS order's receipts once PosAPI's first answer is in. */
export const receiptsOf = async (sales: Client, contentId: string) => {
  await expect
    .poll(
      async () =>
        (await sales.ebarimt.receipts({ contentId })).items.map((receipt) => receipt.status),
      LOADED,
    )
    .not.toContain('pending');

  return (await sales.ebarimt.receipts({ contentId })).items;
};

/** Narrows the receipts list with the filter bar's Number field. */
export const filterByNumber = async (page: Page, number: string) => {
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('option', { name: 'Number' }).click();
  await page.getByRole('textbox', { name: 'Value' }).fill(number);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/subject\.number/);
};
