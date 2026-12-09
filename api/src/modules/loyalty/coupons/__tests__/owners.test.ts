import { afterAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addCompany, addCustomer } from '#/test/fake-core.ts';
import { addProgram, givePoints } from '#/test/fake-loyalty.ts';
import { type Client, campaign, couponOf, dealWith } from './helpers.ts';

// A code given to one owner (bought with their points, or from an assignment) works only on
// that owner's sales: a deal whose customer or company it is, or a POS order they buy.

const app = await startApp();

afterAll(app.close);

const Saved = z.object({ orders: z.array(z.object({ error: z.string().optional() })) });

/** A code `owner` buys with 10 points of a new programme in core. */
const boughtBy = async (
  client: Client,
  org: string,
  owner: { ownerType: 'customer' | 'company'; ownerId: string },
) => {
  const program = await addProgram(org);

  await givePoints(org, owner, program.id, 10);

  const sold = await client.couponCampaigns.create(
    campaign({ title: `Shop ${owner.ownerType}`, buyScore: 10, buyProgramId: program.id }),
  );

  return client.coupons.buy({ ...owner, campaignId: sold.id });
};

describe('coupons with an owner', () => {
  it('cost at least a point: core takes no zero points', async () => {
    const org = 'org-cown0';
    const client = clientAs(org);
    const program = await addProgram(org);

    await expect(
      client.couponCampaigns.create(campaign({ buyScore: 0, buyProgramId: program.id })),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('belong to who bought them and work only on their deals', async () => {
    const org = 'org-cown1';
    const client = clientAs(org);
    const { deal, open, tea, customer } = await dealWith(client, org);
    const { code } = await boughtBy(client, org, { ownerType: 'customer', ownerId: customer.id });

    expect(await couponOf(client, code)).toMatchObject({
      ownerType: 'customer',
      ownerId: customer.id,
    });

    const other = await client.deals.create({
      stageId: open,
      name: 'Other',
      customerId: addCustomer(org, { firstName: 'Dorj' }).id,
      lines: [{ productId: tea.id, quantity: 1 }],
    });

    const walkIn = await client.deals.create({
      stageId: open,
      name: 'Walk-in',
      lines: [{ productId: tea.id, quantity: 1 }],
    });

    await expect(client.coupons.setOnDeal({ dealId: other.id, code })).rejects.toThrow(
      'This coupon belongs to another customer: only their sales can use it',
    );
    await expect(client.coupons.setOnDeal({ dealId: walkIn.id, code })).rejects.toThrow(
      'This coupon belongs to one customer: add them to the sale to use it',
    );
    expect(await client.coupons.setOnDeal({ dealId: deal.id, code })).toMatchObject({ code });
  });

  it('work on a deal of the company that owns them', async () => {
    const org = 'org-cown2';
    const client = clientAs(org);
    const { open, tea } = await dealWith(client, org);
    const company = addCompany(org, 'Mono');
    const { code } = await boughtBy(client, org, { ownerType: 'company', ownerId: company.id });

    const deal = await client.deals.create({
      stageId: open,
      name: 'Office tea',
      customerId: addCustomer(org, { firstName: 'Saraa' }).id,
      companyId: company.id,
      lines: [{ productId: tea.id, quantity: 1 }],
    });

    expect(await client.coupons.setOnDeal({ dealId: deal.id, code })).toMatchObject({ code });
  });

  it('work at the till only for the buyer who owns them', async () => {
    const org = 'org-cown3';
    const client = clientAs(org);
    const { tea, customer } = await dealWith(client, org);
    const { code } = await boughtBy(client, org, { ownerType: 'customer', ownerId: customer.id });
    const { token } = await client.pos.create({ name: 'Till', acceptCoupons: true });
    const lines = [{ productId: tea.id, quantity: 1, unitPrice: 10_000 }];

    const check = (buyerId: string) =>
      app.callPos(token, '/coupons/check', { code, buyerType: 'customer', buyerId, lines });

    expect(await check('someone-else')).toEqual({
      status: 400,
      json: { message: 'This coupon belongs to another customer: only their sales can use it' },
    });
    expect((await check(customer.id)).status).toBe(200);

    const saved = await app.callPos(token, '/orders', {
      orders: [
        {
          id: 'a',
          number: 'N-a',
          createdAt: '2026-11-14T02:00:00Z',
          paidAt: '2026-11-14T02:05:00Z',
          status: 'complete',
          cashAmount: 9_000,
          buyerType: 'customer',
          buyerId: 'someone-else',
          couponCode: code,
          lines: [{ ...lines[0], name: 'Tea', discount: 1_000 }],
        },
      ],
    });

    expect(Saved.parse(saved.json).orders[0]?.error).toBe(
      'This coupon belongs to another customer: only their sales can use it',
    );
  });
});
