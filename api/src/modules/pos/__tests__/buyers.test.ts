import { afterAll, describe, expect, it } from 'vite-plus/test';
import { PosBuyer, PosBuyers, TaxpayerCompany } from '#/modules/pos/client/contract.ts';
import { clientAs } from '#/test/client.ts';
import { startApp } from '#/test/app.ts';
import { addCompany, addCustomer } from '#/test/fake-core.ts';
import { startPosApi, TAXPAYER } from '#/test/fake-posapi.ts';

const app = await startApp();
const posApi = await startPosApi();

afterAll(async () => {
  app.close();
  await posApi.close();
});

const till = async (orgId: string) => {
  const { token } = await clientAs(orgId).pos.create({ name: 'Till' });

  return (path: string, body: unknown) => app.callPos(token, path, body);
};

describe('pos client buyers', () => {
  it('finds customers and companies in core', async () => {
    addCustomer('org-b1', { firstName: 'Bold', lastName: 'Bat', primaryPhone: '99112233' });
    addCustomer('org-b1', { firstName: 'Saraa', primaryPhone: '88001122' });
    addCompany('org-b1', 'Nomin LLC', '5512345');

    const call = await till('org-b1');

    const people = PosBuyers.parse(
      (await call('/buyers/search', { kind: 'customer', search: 'Bold' })).json,
    );

    const firms = PosBuyers.parse(
      (await call('/buyers/search', { kind: 'company', search: 'Nomin' })).json,
    );

    expect(people.buyers).toMatchObject([
      { kind: 'customer', name: 'Bold Bat', phone: '99112233' },
    ]);
    expect(firms.buyers).toMatchObject([{ kind: 'company', name: 'Nomin LLC', code: '5512345' }]);
  });

  it('adds a customer once by phone, and asks for a phone or an email', async () => {
    const call = await till('org-b2');

    const first = PosBuyer.parse(
      (await call('/buyers', { firstName: 'Tuya', primaryPhone: '95556677' })).json,
    );

    const again = PosBuyer.parse(
      (await call('/buyers', { firstName: 'Tuya', primaryPhone: '95556677' })).json,
    );

    expect(again.id).toBe(first.id);
    expect((await call('/buyers', { firstName: 'Nobody' })).status).toBe(400);
  });

  it('finds the company a receipt is made out to at the tax office', async () => {
    await clientAs('org-b3').ebarimt.saveSettings({
      companyName: 'Shop LLC',
      posApiUrl: posApi.url,
      checkTaxpayerUrl: posApi.checkTaxpayerUrl,
      merchantTin: '12345678901',
      districtCode: '0101',
      classificationCode: '1234567',
    });

    const call = await till('org-b3');
    const found = await call('/companies/find', { no: TAXPAYER.regNo });

    expect(TaxpayerCompany.parse(found.json)).toEqual({ tin: TAXPAYER.tin, name: TAXPAYER.name });
    expect(await call('/companies/find', { no: '7654321' })).toMatchObject({
      status: 400,
      json: { message: 'No company with registration number 7654321' },
    });
  });
});
