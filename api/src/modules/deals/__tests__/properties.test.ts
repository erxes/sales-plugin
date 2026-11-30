import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { DEAL_FIELDS_TYPE } from '#/fields.ts';
import { withOrg } from '#/db/client.ts';
import { deals } from '#/db/schema/deals.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addField } from '#/test/fake-fields.ts';

const dealIn = async (orgId: string, properties: Record<string, unknown> = {}) => {
  const client = clientAs(orgId);
  const { stages } = await pipelineWith(client, ['Open']);

  const deal = await client.deals.create({
    stageId: stages[0]?.id ?? '',
    name: 'Laptop',
  });

  // The answers an integration wrote on the row, as accounting's and Erkhet's land there.
  if (Object.keys(properties).length) {
    await withOrg(orgId, (tx) => tx.update(deals).set({ properties }).where(eq(deals.id, deal.id)));
  }

  return { client, deal };
};

describe("a deal's Data Extensions fields", () => {
  it('saves a patch core checked, by field id, and keeps the keys it did not touch', async () => {
    const orgId = 'org-prop1';
    const note = addField(orgId, DEAL_FIELDS_TYPE);
    const seats = addField(orgId, DEAL_FIELDS_TYPE, 'number');

    const { client, deal } = await dealIn(orgId, {
      legacy: { nested: true },
      erkhetAnswer: 'kept',
    });

    await expect(
      client.deals.saveProperties({ id: deal.id, patch: { [note.id]: '  rush  ', [seats.id]: 4 } }),
    ).resolves.toEqual({
      legacy: { nested: true },
      erkhetAnswer: 'kept',
      [note.id]: 'rush',
      [seats.id]: 4,
    });

    // The Fields tab reads the values by id; the deal keeps every key.
    await expect(client.deals.properties({ id: deal.id })).resolves.toEqual({
      legacy: { nested: true },
      erkhetAnswer: 'kept',
      [note.id]: 'rush',
      [seats.id]: 4,
    });

    await client.deals.saveProperties({ id: deal.id, patch: { [seats.id]: null } });

    await expect(client.deals.get({ id: deal.id })).resolves.toMatchObject({
      properties: { legacy: { nested: true }, erkhetAnswer: 'kept', [note.id]: 'rush' },
    });
  });

  it("passes core's refusal on and changes nothing", async () => {
    const orgId = 'org-prop2';
    const seats = addField(orgId, DEAL_FIELDS_TYPE, 'number');
    const { client, deal } = await dealIn(orgId);

    await expect(
      client.deals.saveProperties({ id: deal.id, patch: { [seats.id]: 'many' } }),
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_INPUT',
      data: { issues: [{ path: ['patch', seats.id] }] },
    });
    await expect(
      client.deals.saveProperties({ id: deal.id, patch: { 'no-such-field': 'x' } }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_INPUT' });
    await expect(client.deals.properties({ id: deal.id })).resolves.toEqual({});
  });

  it('checks the field values a create sends and asks for the required ones', async () => {
    const orgId = 'org-prop5';
    const note = addField(orgId, DEAL_FIELDS_TYPE);
    const seats = addField(orgId, DEAL_FIELDS_TYPE, 'number', { required: true });
    const client = clientAs(orgId);
    const { stages } = await pipelineWith(client, ['Open']);

    // A required field left empty stops the create, with core's refusal passed on.
    await expect(
      client.deals.create({ stageId: stages[0]?.id ?? '', name: 'No seats' }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_INPUT' });
    await expect(
      client.deals.create({
        stageId: stages[0]?.id ?? '',
        name: 'No seats',
        properties: { [seats.id]: 4, 'no-such-field': 'x' },
      }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_INPUT' });

    const deal = await client.deals.create({
      stageId: stages[0]?.id ?? '',
      name: 'Laptop',
      properties: { [note.id]: '  rush  ', [seats.id]: 4 },
    });

    // The checked values by field id.
    await expect(client.deals.properties({ id: deal.id })).resolves.toEqual({
      [note.id]: 'rush',
      [seats.id]: 4,
    });
  });

  it("is another organisation's to see, and needs the deal permissions", async () => {
    const orgId = 'org-prop3';
    const note = addField(orgId, DEAL_FIELDS_TYPE);
    const { deal } = await dealIn(orgId);

    await expect(clientAs('org-prop4').deals.properties({ id: deal.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(clientAs(orgId, []).deals.properties({ id: deal.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      clientAs(orgId, ['sales.deal.view']).deals.saveProperties({
        id: deal.id,
        patch: { [note.id]: 'x' },
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
