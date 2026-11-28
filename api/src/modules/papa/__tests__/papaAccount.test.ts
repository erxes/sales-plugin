import { afterAll, describe, expect, it } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { papaControl } from '#/test/fake-papa.ts';
import { FAKE_PAPA_SECRET } from '#/test/fake-papa-store.ts';
import { papaSetUp } from './papaSetUp.ts';

// The Papa account: the staff member orders are made as, the pick-up addresses, and Papa
// refusing a price.

const app = await startApp();

afterAll(app.close);

const staff = {
  phone: '+976 9911-2233',
  email: 'shop@dts.mn',
  firstname: 'Saraa',
  lastname: 'Bold',
};

describe('papa account', () => {
  it('asks for the secret the first time, and for a staff member when Papa has none', async () => {
    const client = clientAs('org-pa13');

    await expect(
      client.papa.saveAccount({ environment: 'test', clientId: 'no-staff' }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Enter the Papa client secret',
    });

    const noStaff = (more: { staff?: typeof staff } = {}) =>
      client.papa.saveAccount({
        environment: 'test',
        clientId: 'no-staff',
        clientSecret: FAKE_PAPA_SECRET,
        ...more,
      });

    const asks =
      'This Papa account has no staff member yet: fill in the staff phone, email and name';

    await expect(noStaff()).rejects.toMatchObject({ code: 'BAD_REQUEST', message: asks });
    await expect(noStaff({ staff: { ...staff, phone: '12-34' } })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: asks,
    });
    await expect(client.papa.account()).resolves.toBeNull();

    await expect(noStaff({ staff })).resolves.toMatchObject({
      clientId: 'no-staff',
      staffId: 'staff-new',
    });
    await expect(papaControl.sentTo('/staff/create')).resolves.toEqual([
      { ...staff, phone: '99112233', role: 'SUPER_ADMIN' },
    ]);
  });

  it("makes orders as the account's active admin when Papa names no staff member", async () => {
    const client = clientAs('org-pa14');

    await expect(
      client.papa.saveAccount({
        environment: 'test',
        clientId: 'list-staff',
        clientSecret: FAKE_PAPA_SECRET,
      }),
    ).resolves.toMatchObject({ staffId: 'staff-admin' });
  });

  it('lists every pick-up address over Papa’s pages, and adds one', async () => {
    const client = clientAs('org-pa15');

    await client.papa.saveAccount({
      environment: 'test',
      clientId: 'many-addresses',
      clientSecret: FAKE_PAPA_SECRET,
    });

    const rows = await client.papa.addresses();

    expect(rows).toHaveLength(25);
    expect(rows[0]).toEqual({
      id: 'addr-1',
      address: 'Shop 1',
      locationId: '7',
      latitude: 47.9,
      longitude: 106.9,
    });
    expect(rows.at(-1)?.id).toBe('addr-25');

    await expect(
      client.papa.addAddress({
        locationId: '7',
        address: '  Zaisan 11  ',
        latitude: 47.88,
        longitude: 106.92,
      }),
    ).resolves.toEqual({ id: 'addr-new' });
    await expect(papaControl.sentTo('/address/create')).resolves.toEqual([
      {
        staff_id: 'staff-1',
        location_id: '7',
        address: 'Zaisan 11',
        latitude: '47.88',
        longitude: '106.92',
      },
    ]);
  });

  it('says why Papa will not price a delivery', async () => {
    const outside = await papaSetUp(app, 'org-pa16', { addressId: 'addr-outside' });
    const [order] = await outside.push(outside.delivery('m'));
    const orderId = order?.id ?? '';

    await expect(outside.quoted(orderId)).rejects.toThrow(
      /буруу.*Papa refused the POS's pick-up address: pick one inside Papa's area/,
    );
    await expect(
      outside.client.papa.quote({ orderId, address: 'Nowhere', latitude: 0, longitude: 106.9 }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Papa has no delivery point within about 1 km of this pin',
    });
  });
});
