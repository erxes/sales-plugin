import { describe, expect, it } from 'vite-plus/test';
import { ALL_PERMISSIONS } from '#/core.ts';
import { customerIn, walletIn } from '#/modules/loyalty/__tests__/helpers.ts';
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
});
