import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { LOYALTY_EVENTS } from '#/loyalty-manifest.ts';
import { auditOf, clientAs, eventsOf } from '#/test/client.ts';
import { atTime, customerIn, day, discountCampaign, issueTo, now, voucherFor } from './helpers.ts';

// What a member does to a voucher by hand: takes it back, records it used elsewhere, gives it
// longer, or deletes one nothing used. Its terms and owner never change.

afterEach(() => {
  vi.useRealTimers();
});

const eventOf = async (org: string, type: string) =>
  (await eventsOf(org)).filter((event) => event.type === type);

describe('changing a voucher by hand', () => {
  it('cancels an unused voucher, saying why, and only once', async () => {
    const org = 'org-vm1';
    const client = clientAs(org);
    const { voucher, customer } = await voucherFor(client, org);

    await expect(client.vouchers.cancel({ id: voucher.id, reason: ' ' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });

    const cancelled = await client.vouchers.cancel({ id: voucher.id, reason: 'Wrong customer' });

    expect(cancelled).toMatchObject({
      status: 'cancelled',
      state: 'cancelled',
      cancelReason: 'Wrong customer',
      cancelledBy: `user-${org}`,
    });
    expect((await client.vouchers.get({ id: voucher.id })).history).toMatchObject([
      { action: 'issued' },
      { action: 'cancelled', note: 'Wrong customer', createdBy: `user-${org}` },
    ]);
    expect(await eventOf(org, LOYALTY_EVENTS.voucherCancelled)).toMatchObject([
      {
        subjectId: customer.id,
        summary: 'cancelled voucher Birthday: Wrong customer',
        payload: { voucherId: voucher.id, note: 'Wrong customer' },
      },
    ]);
    expect(await auditOf(org)).toContain('sales.voucher.cancelled');

    await expect(client.vouchers.cancel({ id: voucher.id, reason: 'Again' })).rejects.toThrow(
      'This voucher is cancelled: only an unused one can be cancelled',
    );
    await expect(client.vouchers.markUsed({ id: voucher.id, note: 'At the shop' })).rejects.toThrow(
      'This voucher is cancelled: only an unused one can be marked used',
    );
  });

  it('lets only one of two members side by side take a voucher', async () => {
    const org = 'org-vm6';
    const client = clientAs(org);
    const { voucher } = await voucherFor(client, org);
    const side = Array.from({ length: 4 });

    // Reads side by side first, so each change finds a connection open and they truly overlap.
    await Promise.all(side.map(() => client.vouchers.list({})));

    const results = await Promise.allSettled(
      side.map((_, index) =>
        index % 2
          ? client.vouchers.cancel({ id: voucher.id, reason: `Cancel ${index}` })
          : client.vouchers.markUsed({ id: voucher.id, note: `Used ${index}` }),
      ),
    );

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);

    const { history } = await client.vouchers.get({ id: voucher.id });

    expect(history.map((row) => row.action)).toHaveLength(2);
  });

  it('marks an unused voucher used where the member says', async () => {
    const org = 'org-vm2';
    const client = clientAs(org);
    const { voucher } = await voucherFor(client, org);

    const used = await client.vouchers.markUsed({ id: voucher.id, note: 'Paper voucher' });

    expect(used).toMatchObject({ status: 'used', state: 'used' });
    expect(used.usedAt).toBeInstanceOf(Date);
    expect((await client.vouchers.get({ id: voucher.id })).history.at(-1)).toMatchObject({
      action: 'marked_used',
      note: 'Paper voucher',
    });
    expect(await eventOf(org, LOYALTY_EVENTS.voucherUsed)).toMatchObject([
      { summary: 'marked voucher Birthday used: Paper voucher', payload: { targetType: null } },
    ]);
    expect(await auditOf(org)).toContain('sales.voucher.marked_used');

    await expect(client.vouchers.markUsed({ id: voucher.id, note: 'Twice' })).rejects.toThrow(
      'This voucher is used: only an unused one can be marked used',
    );
    await expect(client.vouchers.cancel({ id: voucher.id, reason: 'Late' })).rejects.toThrow(
      'This voucher is used: only an unused one can be cancelled',
    );
  });

  it('gives a voucher longer, never past its campaign’s finish date of use', async () => {
    const org = 'org-vm3';
    const client = clientAs(org);
    const finish = new Date(now + 30 * day);

    const { voucher } = await voucherFor(client, org, {
      validityCount: 1,
      validityUnit: 'week',
      finishDateOfUse: finish,
    });

    const later = new Date(now + 20 * day);
    const extended = await client.vouchers.extend({ id: voucher.id, endsAt: later });

    expect(extended).toMatchObject({ endsAt: later, expiresAt: later, state: 'new' });
    expect((await client.vouchers.get({ id: voucher.id })).history.at(-1)).toMatchObject({
      action: 'extended',
      note: later.toISOString(),
    });
    expect(await auditOf(org)).toContain('sales.voucher.extended');

    await expect(
      client.vouchers.extend({ id: voucher.id, endsAt: new Date(now + 10 * day) }),
    ).rejects.toThrow('The new end must be after the current one');
    await expect(
      client.vouchers.extend({ id: voucher.id, endsAt: new Date(now + 31 * day) }),
    ).rejects.toThrow('No voucher of Birthday works past its finish date of use');
    await expect(
      client.vouchers.extend({ id: 'no-such-voucher', endsAt: later }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('extends an expired voucher back to working, but not one that never ends', async () => {
    const org = 'org-vm4';
    const client = clientAs(org);
    const ann = customerIn(org);

    const campaign = await client.voucherCampaigns.create(
      discountCampaign({ validityCount: 1, validityUnit: 'day' }),
    );

    const [expired = ''] = await atTime(new Date(now - 10 * day), async () => {
      const { issued } = await issueTo(client, campaign.id, [ann.id]);

      return issued;
    });

    expect((await client.vouchers.get({ id: expired })).state).toBe('expired');

    await expect(
      client.vouchers.extend({ id: expired, endsAt: new Date(now - day) }),
    ).rejects.toThrow('The new end must be in the future');

    const revived = await client.vouchers.extend({ id: expired, endsAt: new Date(now + day) });

    expect(revived.state).toBe('new');

    const { voucher: endless } = await voucherFor(client, org);

    await expect(
      client.vouchers.extend({ id: endless.id, endsAt: new Date(now + day) }),
    ).rejects.toThrow('This voucher never expires');
  });

  it('deletes the vouchers nothing used, with their history, and keeps the rest', async () => {
    const org = 'org-vm5';
    const client = clientAs(org);
    const ann = customerIn(org);
    const campaign = await client.voucherCampaigns.create(discountCampaign());
    const { issued } = await issueTo(client, campaign.id, [ann.id]);
    const [unused = ''] = issued;

    const [cancelled = '', used = ''] = (
      await Promise.all([
        issueTo(client, campaign.id, [ann.id]),
        issueTo(client, campaign.id, [ann.id]),
      ])
    ).flatMap((result) => result.issued);

    await client.vouchers.cancel({ id: cancelled, reason: 'Wrong one' });
    await client.vouchers.markUsed({ id: used, note: 'At the fair' });

    const result = await client.vouchers.remove({
      ids: [unused, cancelled, used, 'no-such-voucher'],
    });

    expect(result.removed).toEqual([unused]);
    expect(result.kept.toSorted()).toEqual([cancelled, used].toSorted());
    await expect(client.vouchers.get({ id: unused })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await client.vouchers.list({})).totalCount).toBe(2);
    expect(await auditOf(org)).toContain('sales.voucher.removed');
  });
});
