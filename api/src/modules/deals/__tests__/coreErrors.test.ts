import { ORPCError } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addCustomer, refuseContacts, setContactsDown } from '#/test/fake-core.ts';

describe('a deal while core refuses or is down', () => {
  it("passes core's refusal of a contact on, and only core not answering as 503", async () => {
    const orgId = 'org-dcore';
    const client = clientAs(orgId);
    const { stages } = await pipelineWith(client, ['Open']);
    const stageId = stages[0]?.id ?? '';
    const customer = addCustomer(orgId, { firstName: 'Ada' });
    const create = () => client.deals.create({ stageId, name: 'X', customerId: customer.id });
    const issues = [{ path: ['id'], message: 'Too long' }];

    refuseContacts(
      orgId,
      new ORPCError('INVALID_INPUT', { status: 400, message: 'Bad id', data: { issues } }),
    );
    await expect(create()).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      status: 400,
      message: 'Bad id',
      data: { issues },
    });

    // Core refusing sales' own token is sales' fault, not the member's: core is unavailable.
    refuseContacts(orgId, new ORPCError('UNAUTHORIZED', { status: 401 }));
    await expect(create()).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE', status: 503 });

    setContactsDown(orgId, true);
    await expect(create()).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE', status: 503 });

    refuseContacts(orgId, null);
    await expect(create()).resolves.toMatchObject({ customerId: customer.id });
  });
});
