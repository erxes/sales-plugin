import { describe, expect, it } from 'vite-plus/test';
import { ZodError } from 'zod';
import { permission } from '#/core.ts';
import { LOYALTY_ACTIONS, LOYALTY_RECORD_TYPES } from '#/loyalty-manifest.ts';
import { runAction } from '#/modules/automations/actions.ts';
import { automationRecords } from '#/modules/automations/records.ts';
import { clientAs, memberOf } from '#/test/client.ts';
import { addCompany } from '#/test/fake-core.ts';
import { customerIn, day, discountCampaign, near, now } from '../vouchers/__tests__/helpers.ts';

// "Give a voucher" in an automation, and the campaigns its picker and the voucher events'
// conditions offer.

type Subject = { type: string; id: string } | null;

/** Step 1 of run `runId`, as core sends it: once per run step, as its owner. */
const give = (orgId: string, runId: string, subject: Subject, input: Record<string, string>) =>
  runAction(
    { orgId, userId: 'automation-owner', automationId: 'auto-1', runId },
    LOYALTY_ACTIONS.giveVoucher,
    `${runId}:step-1`,
    { input, context: { subject } },
  );

type Output = Awaited<ReturnType<typeof give>>;

/** The voucher campaigns the step's picker offers a member of `orgId` holding `permissions`. */
const records = (orgId: string, permissions: string[]) =>
  automationRecords(memberOf(orgId, permissions, 'builder'), LOYALTY_RECORD_TYPES.voucherCampaign);

/** When the voucher a step gave stops working; null: never. */
const endOf = (output: Output) =>
  typeof output.expiresAt === 'string' ? new Date(output.expiresAt) : null;

describe('the give-a-voucher action', () => {
  it('gives the run’s customer or company one voucher, once per run step', async () => {
    const org = 'org-gv1';
    const client = clientAs(org);
    const ann = { type: 'customer', id: customerIn(org, 'Ann').id };
    const mono = { type: 'company', id: addCompany(org, 'Mono').id };
    const birthday = await client.voucherCampaigns.create(discountCampaign());
    const input = { campaignId: birthday.id, validityCount: '', validityUnit: '' };
    const first = await give(org, 'run-1', ann, input);

    // Core retries the step: the same answer, and no second voucher.
    expect(await give(org, 'run-1', ann, input)).toEqual(first);

    const second = await give(org, 'run-2', mono, input);
    const { items } = await client.vouchers.list({ campaignId: birthday.id });
    const [company, customer] = items;

    expect(items).toHaveLength(2);
    expect(first).toEqual({ voucherId: customer?.id, expiresAt: null });
    expect(second).toEqual({ voucherId: company?.id, expiresAt: null });
    expect(customer).toMatchObject({
      ownerType: 'customer',
      ownerId: ann.id,
      state: 'new',
      source: 'automation',
      sourceId: 'run-1',
      createdBy: 'automation-owner',
    });
    expect(company).toMatchObject({ ownerType: 'company', ownerId: mono.id, sourceId: 'run-2' });
  });

  it('ends the voucher after the step’s own term, never past the campaign’s last day of use', async () => {
    const org = 'org-gv2';
    const client = clientAs(org);

    const summer = await client.voucherCampaigns.create(
      discountCampaign({ finishDateOfUse: new Date(now + 10 * day) }),
    );

    const term = async (runId: string, validityCount: string, validityUnit: string) =>
      endOf(
        await give(
          org,
          runId,
          { type: 'customer', id: customerIn(org).id },
          { campaignId: summer.id, validityCount, validityUnit },
        ),
      );

    expect(near(await term('run-1', '7', 'day'), now + 7 * day)).toBe(true);
    expect(near(await term('run-2', '1', 'week'), now + 7 * day)).toBe(true);
    // A month would pass the campaign's last day of use: it ends then.
    expect(near(await term('run-3', '1', 'month'), now + 10 * day)).toBe(true);
    // Days when the unit is left empty; the campaign's own term with no count.
    expect(near(await term('run-4', '3', ''), now + 3 * day)).toBe(true);
    expect(near(await term('run-5', '', ''), now + 10 * day)).toBe(true);
    await expect(term('run-6', '0', 'day')).rejects.toBeInstanceOf(ZodError);
  });

  it('skips with why when the run has no customer or company, the owner is at the limit, or the campaign gives none', async () => {
    const org = 'org-gv3';
    const client = clientAs(org);
    const ann = { type: 'customer', id: customerIn(org, 'Ann').id };
    const once = await client.voucherCampaigns.create(discountCampaign({ ownerLimit: 1 }));

    const campaign = async (title: string, fields: Parameters<typeof discountCampaign>[0]) =>
      (await client.voucherCampaigns.create(discountCampaign({ title, ...fields }))).id;

    const nobody = { voucherId: null, skipped: 'The run has no customer or company' };

    expect(await give(org, 'run-1', null, { campaignId: once.id })).toEqual(nobody);
    expect(
      await give(org, 'run-2', { type: 'deal', id: 'deal-1' }, { campaignId: once.id }),
    ).toEqual(nobody);
    expect(await give(org, 'run-3', ann, { campaignId: once.id })).not.toHaveProperty('skipped');
    expect(await give(org, 'run-4', ann, { campaignId: once.id })).toEqual({
      voucherId: null,
      skipped: 'Already got 1 voucher of this campaign',
    });

    const skipOf = async (runId: string, campaignId: string) =>
      (await give(org, runId, ann, { campaignId })).skipped;

    expect(await skipOf('run-5', await campaign('Later', { status: 'draft' }))).toBe(
      'Later is not active',
    );
    expect(await skipOf('run-6', await campaign('Spring', { endDate: new Date(now - day) }))).toBe(
      'Spring has ended',
    );
    expect(
      await skipOf('run-7', await campaign('Summer', { startDate: new Date(now + day) })),
    ).toBe('Summer has not started yet');

    // A campaign that is gone, or another organisation's, is the step's mistake.
    await expect(give(org, 'run-8', ann, { campaignId: 'no-such-campaign' })).rejects.toThrow(
      'No such voucher campaign',
    );
    await expect(give('org-gv3-other', 'run-9', ann, { campaignId: once.id })).rejects.toThrow(
      'No such voucher campaign',
    );
    expect((await client.vouchers.list({ ownerId: ann.id })).totalCount).toBe(1);
  });

  it('offers the campaigns that give vouchers now or will, to members who see vouchers', async () => {
    const org = 'org-gv4';
    const client = clientAs(org);

    const create = async (title: string, fields: Parameters<typeof discountCampaign>[0] = {}) =>
      client.voucherCampaigns.create(discountCampaign({ title, ...fields }));

    const birthday = await create('Birthday');
    const anniversary = await create('Anniversary', { startDate: new Date(now + day) });
    const trashed = await create('Trashed');

    await client.voucherCampaigns.update({ id: trashed.id, status: 'trash' });
    await create('Draft', { status: 'draft' });
    await create('Ended', { endDate: new Date(now - day) });
    await create('Stopped working', { finishDateOfUse: new Date(now - day) });

    expect(await records(org, [permission('voucher.view')])).toEqual([
      { value: anniversary.id, label: 'Anniversary' },
      { value: birthday.id, label: 'Birthday' },
    ]);
    expect(await records(org, [permission('voucher.manage')])).toHaveLength(2);
    expect(await records('org-gv4-other', [permission('voucher.view')])).toEqual([]);
    expect(await records(org, [permission('loyalty.view')])).toEqual([]);
  });
});
