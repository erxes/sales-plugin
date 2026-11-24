import type { Page } from '@playwright/test';
import type { Client } from '@sales/api';
import { z } from 'zod';
import { answerTo, type coreClient, expect, test, unique } from './fixtures.ts';
import { startHub } from './hub.ts';
import { button } from './settings.ts';

// A cash-up's whole way, with a real POS hub: the till counts and confirms it, sales takes it,
// erxes shows it as the cashier saw it, the office sends it back, the hub opens it again, and
// the corrected one returns. Amounts are in the smallest unit: tea is 4,000.00, a latte 8,500.00.

const TILL_PASSWORD = 'Till-e2e-pass-1';
const TEA = 400_000;
const LATTE = 850_000;

const Session = z.object({ token: z.string() });
const Order = z.object({ id: z.string() });

const Cover = z.object({
  id: z.string(),
  status: z.string(),
  details: z.array(z.object({ paidType: z.string(), expected: z.number(), counted: z.number() })),
});

const Reopened = z.object({ reopened: z.number() });
const Anything = z.unknown();

type Core = ReturnType<typeof coreClient>;

type Hub = Awaited<ReturnType<typeof startHub>>;

type Payment = { cashAmount?: number; paidAmounts?: { type: string; amount: number }[] };

/**
 * A POS that takes Khan's cards and sells tea and lattes, with an admin and a cashier who have
 * till passwords: synthetic members made once per stack and theme (`scope`), so runs on a
 * developer's stack don't pile up people. Never the owner, whose own till password that stack
 * may be using.
 */
const cafe = async (api: Core, sales: Client, { tag, scope }: { tag: string; scope: string }) => {
  const member = async (role: string) => {
    const email = `till-${role}-${scope}@e2e.test`;
    const { data } = await api.users.list({ search: email });

    const user =
      data.find((one) => one.email === email) ??
      (await api.users.add({ fullName: `Till ${role} ${scope}`, email }));

    await sales.posPasswords.set({ userId: user.id, password: TILL_PASSWORD });

    return { id: user.id, email };
  };

  const admin = await member('admin');
  const cashier = await member('cashier');

  const pos = await sales.pos.create({
    name: `Cafe ${tag}`,
    adminIds: [admin.id],
    cashierIds: [cashier.id],
    paymentTypes: [{ type: 'khaanCard', title: 'Khan card' }],
  });

  const category = await api.productCategories.create({ name: `Drinks ${tag}` });

  const product = (name: string, price: number) =>
    api.products.create({ kind: 'goods', name: `${name} ${tag}`, price, categoryId: category.id });

  const tea = await product('Tea', TEA);
  const latte = await product('Latte', LATTE);

  await sales.pos.setProductGroups({
    posId: pos.id,
    groups: [{ name: 'Drinks', categoryIds: [category.id] }],
  });

  return { pos, admin, cashier, tea, latte };
};

/** The hub set up for the POS, with its cashier and its admin signed in. */
const tillOf = async (hub: Hub, shop: Awaited<ReturnType<typeof cafe>>) => {
  await hub.call('configs/fetch', Anything, { token: shop.pos.token });

  const signIn = async (email: string) =>
    (await hub.call('auth/login', Session, { posId: shop.pos.id, email, password: TILL_PASSWORD }))
      .token;

  const cashier = await signIn(shop.cashier.email);

  /** One of the product, paid and settled by the cashier. */
  const sell = async (productId: string, payment: Payment) => {
    const order = await hub.call(
      'orders/save',
      Order,
      { items: [{ productId, quantity: 1 }] },
      cashier,
    );

    await hub.call('orders/addPayment', Anything, { id: order.id, ...payment }, cashier);
    await hub.call('orders/settle', Anything, { id: order.id }, cashier);

    return order;
  };

  /** Saves the cash counted as that many 1,000 notes, confirms the cash-up and sends it. */
  const confirmWith = async (id: string, thousands: number, description: string) => {
    const notes = [
      { kind: 'cash', kindOfVal: 1000, value: thousands, amount: thousands * 100_000 },
    ];

    await hub.call(
      'covers/save',
      Cover,
      { id, description, details: [{ paidType: 'cash', paidSummary: notes }] },
      cashier,
    );
    await hub.call('covers/confirm', Cover, { id }, cashier);
    await hub.call('sync/now', Anything, {}, cashier);
  };

  return { cashier, admin: await signIn(shop.admin.email), sell, confirmWith };
};

/** The POS's covers page, once its list has answered. */
const openCovers = async (page: Page, posId: string, reload = false) => {
  const listed = answerTo(page, 'posCovers/list');

  await (reload ? page.reload() : page.goto(`/sales/pos/${posId}/covers`));
  await listed;
};

test('a cash-up goes from the till to erxes, comes back to be corrected, and returns', async ({
  page,
  api,
  sales,
  pluginURL,
  errors,
}) => {
  const tag = unique();
  const shop = await cafe(api, sales, { tag, scope: test.info().project.name });
  const hub = await startHub(page.request, pluginURL);

  try {
    const till = await tillOf(hub, shop);

    const byCard = await till.sell(shop.tea.id, {
      paidAmounts: [{ type: 'khaanCard', amount: TEA }],
    });

    await till.sell(shop.latte.id, { cashAmount: LATTE });

    // The tea is given back in cash, which only an admin may do.
    const giveBack = { id: byCard.id, cashAmount: TEA, description: 'Wrong order' };

    expect(await hub.refused('orders/return', giveBack, till.cashier)).toBe(403);
    await hub.call('orders/return', Anything, giveBack, till.admin);

    // The hub counts: the latte's cash less the cash given back, and the card's sale whole.
    const cover = await hub.call(
      'covers/fetchAmounts',
      Cover,
      { endAt: new Date().toISOString() },
      till.cashier,
    );

    expect(cover.details).toEqual([
      { paidType: 'cash', expected: LATTE - TEA, counted: 0 },
      { paidType: 'khaanCard', expected: TEA, counted: TEA },
    ]);

    // Khan's terminal settles: booked, then answered.
    const asked = { id: cover.id, resultId: `r-${tag}`, bank: 'khaanCard' };

    await hub.call('covers/terminalResult', Anything, { ...asked, response: null }, till.cashier);
    await hub.call(
      'covers/terminalResult',
      Anything,
      { ...asked, response: '{"ok":1}' },
      till.cashier,
    );

    // The drawer holds 4,000.00 where 4,500.00 was sold: erxes shows it 500.00 short.
    await till.confirmWith(cover.id, 4, `Counted ${tag}`);
    await openCovers(page, shop.pos.id);
    await expect(page.getByRole('cell', { name: /8,000\.00/ })).toBeVisible();
    await expect(page.getByRole('cell', { name: /(^|\D)500\.00/ })).toBeVisible();
    await page
      .getByRole('row')
      .nth(1)
      .getByText(/^\w{3} \d+, \d{4}/)
      .first()
      .click();

    const panel = page.locator('[data-record-side-panel]');
    const row = (name: RegExp) => panel.getByRole('row', { name });

    await expect(row(/Cash.*4,500\.00.*4,000\.00.*500\.00/)).toBeVisible();
    await expect(row(/Khan card.*4,000\.00.*4,000\.00/)).toBeVisible();
    await expect(button(panel, 'Khan card: 1 terminal settlement')).toBeVisible();
    await expect(panel.getByText(`Counted ${tag}`)).toBeVisible();

    // The office sends it back: it leaves erxes, and the hub opens it again.
    await button(page, 'Cover actions').click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await button(page, 'Confirm').click();
    await expect(page.getByText('No covers yet')).toBeVisible();

    expect(await hub.call('covers/reopen', Reopened, {}, till.cashier)).toEqual({ reopened: 1 });
    expect(await hub.call('covers/detail', Cover, { id: cover.id }, till.cashier)).toMatchObject({
      status: 'reconf',
    });

    // The cashier finds the missing 500.00 and confirms again: it is back in erxes, even.
    await till.confirmWith(cover.id, 4.5, `Counted again ${tag}`);
    await openCovers(page, shop.pos.id, true);
    await expect(page.getByRole('cell', { name: /8,500\.00/ })).toBeVisible();
    expect(await hub.call('covers/reopen', Reopened, {}, till.cashier)).toEqual({ reopened: 0 });
  } finally {
    hub.stop();
  }

  expect(errors).toEqual([]);
});
