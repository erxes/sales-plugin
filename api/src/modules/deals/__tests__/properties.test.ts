import { describe, expect, it } from 'vite-plus/test';
import { DEAL_PROPERTIES_TYPE } from '#/modules/deals/properties.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addField } from '#/test/fake-fields.ts';

const dealIn = async (orgId: string, properties: Record<string, unknown> = {}) => {
  const client = clientAs(orgId);
  const { stages } = await pipelineWith(client, ['Open']);

  const deal = await client.deals.create({
    stageId: stages[0]?.id ?? '',
    name: 'Laptop',
    properties,
  });

  return { client, deal };
};

describe("a deal's custom fields", () => {
  it('saves a patch core checked, by field id, and keeps the keys it did not touch', async () => {
    const orgId = 'org-prop1';
    const note = addField(orgId, DEAL_PROPERTIES_TYPE);
    const seats = addField(orgId, DEAL_PROPERTIES_TYPE, 'number');

    const { client, deal } = await dealIn(orgId, {
      legacy: { nested: true },
      erkhetAnswer: 'kept',
    });

    await expect(
      client.deals.saveProperties({ id: deal.id, patch: { [note.id]: '  rush  ', [seats.id]: 4 } }),
    ).resolves.toEqual({ erkhetAnswer: 'kept', [note.id]: 'rush', [seats.id]: 4 });

    // The Properties tab reads field values only; the deal keeps every key.
    await expect(client.deals.properties({ id: deal.id })).resolves.toEqual({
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
    const seats = addField(orgId, DEAL_PROPERTIES_TYPE, 'number');
    const { client, deal } = await dealIn(orgId);

    await expect(
      client.deals.saveProperties({ id: deal.id, patch: { [seats.id]: 'many' } }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_FIELD_VALUE' });
    await expect(
      client.deals.saveProperties({ id: deal.id, patch: { 'no-such-field': 'x' } }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_FIELD' });
    await expect(client.deals.properties({ id: deal.id })).resolves.toEqual({});
  });

  it("is another organisation's to see, and needs the deal permissions", async () => {
    const orgId = 'org-prop3';
    const note = addField(orgId, DEAL_PROPERTIES_TYPE);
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
