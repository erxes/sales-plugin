import { describe, expect, it } from 'vite-plus/test';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addProgram, loyalty } from '#/test/fake-loyalty.ts';

// A pipeline or POS takes a core programme's points as a payment type keyed by the programme: one
// core lists for sales, live, with the rules sales applies before it pays.

const archive = (orgId: string, id: string) =>
  loyalty.forOrg(orgId, { member: 'member-1' }).loyaltyPrograms.archive({ id });

describe('programme payment types', () => {
  it('keys a programme’s row by the programme, names it after it, and lists it once', async () => {
    const client = clientAs('org-wp1');
    const program = await addProgram('org-wp1', { name: 'Bonus' });
    const { pipeline } = await pipelineWith(client, ['Open']);

    const saved = await client.pipelines.update({
      id: pipeline.id,
      name: pipeline.name,
      paymentTypes: [
        { type: 'cash', title: 'Cash' },
        { programId: program.id, minBalance: 100, maxShare: 30 },
        { programId: program.id, title: 'Again' },
      ],
    });

    expect(saved.paymentTypes).toEqual([
      { type: 'cash', title: 'Cash' },
      {
        type: `loyalty_${program.id}`,
        title: 'Bonus',
        programId: program.id,
        minBalance: 100,
        maxShare: 30,
      },
    ]);
  });

  it('keeps loyalty_ codes for programmes', async () => {
    const client = clientAs('org-wp2');
    const { pipeline } = await pipelineWith(client, ['Open']);

    await expect(
      client.pipelines.update({
        id: pipeline.id,
        name: pipeline.name,
        paymentTypes: [{ type: 'loyalty_x', title: 'Fake points' }],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('refuses another organisation’s programme, one not shared with sales, and an archived one', async () => {
    const client = clientAs('org-wp3');
    const other = await addProgram('org-wp3-other');
    const unshared = await addProgram('org-wp3', { plugins: ['ecommerce'] });
    const archived = await addProgram('org-wp3');
    const { pipeline } = await pipelineWith(client, ['Open']);

    await archive('org-wp3', archived.id);

    const save = (programId: string) =>
      client.pipelines.update({
        id: pipeline.id,
        name: pipeline.name,
        paymentTypes: [{ programId }],
      });

    const notListed: unknown = expect.stringContaining('no longer lists Sales');

    for (const program of [other, unshared]) {
      await expect(save(program.id)).rejects.toMatchObject({
        code: 'BAD_REQUEST',
        message: notListed,
        data: { programId: program.id },
      });
    }

    await expect(save(archived.id)).rejects.toThrow('is archived');
  });

  it('lists the programmes core shares with sales, archived ones marked', async () => {
    const org = 'org-wp4';
    const client = clientAs(org);
    const live = await addProgram(org, { name: 'Bonus' });
    const archived = await addProgram(org, { name: 'Old' });

    await archive(org, archived.id);
    await addProgram(org, { name: 'Shop only', plugins: ['ecommerce'] });

    expect(await client.loyaltyPrograms.list()).toMatchObject([
      { id: live.id, name: 'Bonus', archived: false },
      { id: archived.id, name: 'Old', archived: true },
    ]);
  });
});
