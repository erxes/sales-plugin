import { describe, expect, it } from 'vite-plus/test';
import { ALL_PERMISSIONS } from '#/core.ts';
import { customerIn, walletIn } from '#/modules/loyalty/__tests__/helpers.ts';
import { discountCampaign, issueTo } from '#/modules/loyalty/vouchers/__tests__/helpers.ts';
import { clientAs, eventsOf, pipelineWith } from '#/test/client.ts';

const ORG = 'org-agent-key';
const KEY = 'agent-key-of-ann';

describe('an agent acting for a member', () => {
  it("names its key on the events of what it changed, and the member's own change names none", async () => {
    const person = clientAs(ORG, ALL_PERMISSIONS, 'ann');
    const agent = clientAs(ORG, ALL_PERMISSIONS, 'ann', KEY);
    const { stages } = await pipelineWith(person, ['New']);
    const stageId = stages[0]?.id ?? '';
    const wallet = await walletIn(person);
    const customer = customerIn(ORG);
    const points = { ownerType: 'customer' as const, ownerId: customer.id, walletId: wallet.id };

    await person.deals.create({ stageId, name: 'By hand' });
    await agent.deals.create({ stageId, name: 'By the agent' });
    await person.loyaltyAccounts.adjust({ ...points, points: 5, description: 'By hand' });
    await agent.loyaltyAccounts.adjust({ ...points, points: 10, description: 'By the agent' });

    const events = await eventsOf(ORG);

    expect(events.map((event) => [event.type, event.actorUserId, event.agentKeyId])).toEqual([
      ['sales.deal.created', 'ann', null],
      ['sales.deal.created', 'ann', KEY],
      ['sales.loyalty.points_added', 'ann', null],
      ['sales.loyalty.points_added', 'ann', KEY],
    ]);
  });

  it("names its key on the vouchers it gives and cancels, and the member's own give names none", async () => {
    const org = `${ORG}-vouchers`;
    const person = clientAs(org, ALL_PERMISSIONS, 'ann');
    const agent = clientAs(org, ALL_PERMISSIONS, 'ann', KEY);
    const campaign = await person.voucherCampaigns.create(discountCampaign());

    await issueTo(person, campaign.id, [customerIn(org).id]);
    const { issued } = await issueTo(agent, campaign.id, [customerIn(org).id]);
    await agent.vouchers.cancel({ id: issued[0] ?? '', reason: 'Given twice' });

    const events = await eventsOf(org);

    expect(
      events
        .filter((event) => event.type.startsWith('sales.loyalty.voucher_'))
        .map((event) => [event.type, event.actorUserId, event.agentKeyId]),
    ).toEqual([
      ['sales.loyalty.voucher_issued', 'ann', null],
      ['sales.loyalty.voucher_issued', 'ann', KEY],
      ['sales.loyalty.voucher_cancelled', 'ann', KEY],
    ]);
  });
});
