import type { Locator, Page } from '@playwright/test';
import { expect as baseExpect } from './fixtures.ts';

// What the settings specs share: finding a page's buttons and boxes, its pickers and tabs, and
// saving its form.

// On a busy stack a page can take seconds to answer.
export const expect = baseExpect.configure({ timeout: 10_000 });

export const button = (on: Page | Locator, name: string | RegExp) =>
  on.getByRole('button', { name, exact: true });

export const textbox = (page: Page, name: string) =>
  page.getByRole('textbox', { name, exact: true });

/** Clicks `name`, then Confirm in the dialog it opens. */
export const confirmed = async (page: Page, name: string) => {
  await button(page, name).click();
  await button(page, 'Confirm').click();
};

/** Opens the settings page's tab whose name starts with `name`; a mark may follow the name. */
export const openTab = (page: Page, name: string) =>
  page.getByRole('tab', { name: new RegExp(`^${name}`) }).click();

/** Saves the settings form and waits for its toast. */
export const save = async (page: Page, toast: string) => {
  await button(page, 'Save').click();
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText(toast);
};

/** Picks `name` in one of the plugin's pickers, opened by its button. */
export const pick = async (page: Page, opener: RegExp, name: string) => {
  await button(page, opener).click();
  await page.getByPlaceholder('Search', { exact: true }).fill(name);
  await page.getByRole('option', { name }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByPlaceholder('Search', { exact: true })).toHaveCount(0);
};

/** The values of each box `boxes` finds, in order. */
export const expectValues = async (boxes: Locator, values: string[]) => {
  await expect(boxes).toHaveCount(values.length);

  for (const [at, value] of values.entries()) await expect(boxes.nth(at)).toHaveValue(value);
};

/** Sends what the POS app sends, signed with its POS's token. */
export const pushFromTill = async (page: Page, url: string, token: string, body: unknown) => {
  const headers = { authorization: `Bearer ${token}` };
  const response = await page.request.post(url, { headers, data: body });

  expect(response.ok(), await response.text()).toBe(true);
};
