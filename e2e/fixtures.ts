import { AxeBuilder } from '@axe-core/playwright';
import { CORE_API_PREFIX, coreContract } from '@erxes/core-contract';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import { OpenAPILink } from '@orpc/openapi-client/fetch';
import {
  test as base,
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
} from '@playwright/test';
import type { Client } from '@sales/api';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';

export const OWNER_STATE = resolve(import.meta.dirname, 'test-results/.auth/owner.json');

/** A suffix that keeps records from parallel tests (and reruns) apart. */
export const unique = () => randomBytes(3).toString('hex');

/** Playwright's request context as `fetch`, so calls share the page's session cookie. */
const fetchWith =
  (request: APIRequestContext, headers: Record<string, string>) =>
  async (url: string, init: { method: string; headers: Headers; body?: ArrayBuffer }) => {
    const response = await request.fetch(url, {
      method: init.method,
      headers: { ...Object.fromEntries(init.headers), ...headers },
      data: init.body ? Buffer.from(init.body) : undefined,
    });

    // A 204 must have no body at all, not an empty one.
    const body = await response.text();

    return new Response(body || null, { status: response.status(), headers: response.headers() });
  };

/** Core's typed client. Writes carry the header browsers send, which core's CSRF check reads. */
export const coreClient = (request: APIRequestContext, baseURL: string | undefined) => {
  const send = fetchWith(request, { 'sec-fetch-site': 'same-origin' });

  const client: ContractRouterClient<typeof coreContract> = createORPCClient(
    new OpenAPILink(coreContract, {
      url: `${baseURL ?? ''}${CORE_API_PREFIX}`,
      fetch: async (call) =>
        send(call.url, {
          method: call.method,
          headers: call.headers,
          body: call.body ? await call.arrayBuffer() : undefined,
        }),
    }),
  );

  return client;
};

/** The sales API as the signed-in member: core issues the session token, as for the UI. */
const pluginClient = async (
  request: APIRequestContext,
  baseURL: string | undefined,
  pluginURL: string,
) => {
  const { token } = await coreClient(request, baseURL).plugins.session({ name: 'sales' });
  const send = fetchWith(request, { authorization: `Bearer ${token}` });

  const client: Client = createORPCClient(
    new RPCLink({
      url: `${pluginURL}/api/rpc`,
      fetch: async (call) =>
        send(call.url, {
          method: call.method,
          headers: call.headers,
          body: call.method === 'GET' ? undefined : await call.arrayBuffer(),
        }),
    }),
  );

  return client;
};

/** A branch or department made in core, once sales has copied it (core's event triggers that). */
export const unitIn = async (
  api: ReturnType<typeof coreClient>,
  sales: Client,
  input: { kind: 'branch' | 'department'; name: string; parentId?: string },
) => {
  const unit = await api.units.create(input);

  await expect
    .poll(async () => (await sales.teams.list({})).some((team) => team.id === unit.id))
    .toBe(true);

  return unit;
};

/** The header's primary action; an empty list repeats it under its message, later on the page. */
export const pageAction = (page: Page, name: string) => page.getByRole('button', { name }).first();

/** Opens a tab of core's side panel, from its "More" menu when the panel is too narrow for it. */
export const openPanelTab = async (panel: Locator, name: string) => {
  await panel.getByRole('tablist', { name: 'Record navigation' }).waitFor();

  if (!(await panel.getByRole('tab', { name }).isVisible())) {
    await panel.getByRole('button', { name: /More$/ }).click();
    await panel.page().getByRole('menuitem', { name }).click();
  }

  await panel.getByRole('tab', { name }).click();
};

/** The text that opens a list row's record (core's name cell, which isn't a button). */
export const openRow = (within: Page | Locator, name: string | RegExp) =>
  within.getByRole('cell', { name }).getByText(name).click();

/**
 * The plugin's answer to the page's call of `procedure` (`posOrders/list`), which must succeed.
 * Start it before the step that makes the call, a click or a `goto`. `goto` returns at the load
 * event, but a plugin page calls for its data only once core's shell and the plugin's remote have
 * booted, which takes seconds on a busy stack. What the page then shows has the usual time to appear.
 */
export const answerTo = async (page: Page, procedure: string) => {
  const response = await page.waitForResponse(
    (answer) =>
      answer.url().endsWith(`/api/rpc/${procedure}`) && answer.request().method() === 'POST',
  );

  expect(response.ok(), `${procedure} answered ${String(response.status())}`).toBe(true);
};

/**
 * Axe violations in elements core or erxes-ui draws, which the plugin can't fix. Each is a core
 * gap in the PR's report; remove a line when core fixes it.
 */
const CORE_GAPS: Partial<Record<string, { css: string; page?: RegExp }>> = {
  // erxes-ui's Combobox.Trigger passes `aria-required` on to its button.
  'aria-allowed-attr': { css: 'button[aria-required]' },
  // erxes-ui draws form messages, an invalid field's label, Button tone="destructive" and
  // Command.Item variant="destructive" in `text-destructive`, too light on white.
  'color-contrast': {
    css: '.text-destructive:is([id$="-form-item-message"], label[for$="-form-item"], button, [cmdk-item])',
  },
  // The automation builder's field picker opens as a dialog with no name.
  'aria-dialog-name': { css: '[role="dialog"][data-side]', page: /\/automations\// },
};

/** Whether the element axe found breaking `rule` is one of core's in CORE_GAPS. */
const isCoreGap = async (page: Page, rule: string, target: string) => {
  const gap = CORE_GAPS[rule];

  if (!gap || (gap.page && !gap.page.test(page.url()))) return false;

  return page
    .locator(target)
    .first()
    .evaluate((element, selector) => element.matches(selector), gap.css);
};

/**
 * Fails on serious or critical axe violations on the page as it is now, listing
 * each rule with the elements that break it.
 */
export const expectAccessible = async (page: Page) => {
  // The page is checked at rest: loaded, with no loading skeletons but a long table's rows still
  // to load, and its animations over; spinners loop forever, so only animations that end count.
  await page.waitForFunction(
    () =>
      !document.querySelector('.animate-pulse:not(tbody .animate-pulse)') &&
      document
        .getAnimations()
        .every(
          (animation) =>
            animation.playState !== 'running' ||
            animation.effect?.getTiming().iterations === Infinity,
        ),
  );

  const { violations } = await new AxeBuilder({ page }).analyze();

  const blocking: string[] = [];

  for (const violation of violations) {
    if (violation.impact !== 'serious' && violation.impact !== 'critical') continue;

    const nodes = [];

    for (const node of violation.nodes) {
      const target = node.target.join(' ');

      if (!(await isCoreGap(page, violation.id, target))) {
        nodes.push(`  ${target}\n    ${node.html.slice(0, 200)}`);
      }
    }

    if (nodes.length) {
      blocking.push(
        `${violation.id} (${violation.impact}): ${violation.help}\n${nodes.join('\n')}`,
      );
    }
  }

  expect(blocking, `axe on ${page.url()}`).toEqual([]);
};

/**
 * Takes out of `errors` what a spec caused on purpose, such as the 400 of a refused save and
 * the console line the browser logs for it; fails when nothing matched.
 */
export const expectError = (errors: string[], pattern: RegExp) => {
  const before = errors.length;
  const kept = errors.filter((error) => !pattern.test(error));

  expect(before - kept.length, `an error matching ${String(pattern)}`).toBeGreaterThan(0);
  errors.splice(0, before, ...kept);
};

/** Where this host reaches the plugin's API; the config sets it from E2E_PLUGIN_URL. */
export type PluginOptions = { pluginURL: string };

export const test = base.extend<
  PluginOptions & {
    api: ReturnType<typeof coreClient>;
    sales: Client;
    errors: string[];
  }
>({
  pluginURL: ['http://localhost:3399', { option: true }],
  api: async ({ page, baseURL }, use) => {
    await use(coreClient(page.request, baseURL));
  },
  sales: async ({ page, baseURL, pluginURL }, use) => {
    await use(await pluginClient(page.request, baseURL, pluginURL));
  },
  // What went wrong in the page: uncaught errors, console errors and warnings (React's too),
  // failed requests and error answers. A spec that ends with any fails. A query the page
  // cancels on purpose ends ERR_ABORTED, which is not a failure.
  errors: async ({ page }, use) => {
    const errors: string[] = [];

    page.on('pageerror', (error) => errors.push(`uncaught: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') {
        errors.push(`console ${message.type()}: ${message.text()}`);
      }
    });
    page.on('requestfailed', (request) => {
      const reason = request.failure()?.errorText ?? 'failed';

      if (reason !== 'net::ERR_ABORTED')
        errors.push(`${reason}: ${request.method()} ${request.url()}`);
    });
    page.on('response', (response) => {
      if (response.status() >= 400) {
        errors.push(
          `${String(response.status())}: ${response.request().method()} ${response.url()}`,
        );
      }
    });
    await use(errors);
    expect(errors, 'what went wrong in the page').toEqual([]);
  },
});

export { expect };
