import { describe, expect, it } from 'vite-plus/test';
import { convertErkhetSettings, convertRule, convertSyncLog } from '../accounting.ts';
import { convertOrder, convertOrderLines } from '../orders.ts';
import { convertTeam } from '../teams.ts';
import { context, links, rowOf } from './fixtures.ts';

describe('officenext POS orders', () => {
  it('keeps a web visitor out of buyers and prices lines in the smallest unit', () => {
    const order = rowOf(
      convertOrder(
        {
          id: 'order-1',
          number: '0001',
          status: 'complete',
          type: 'delivery',
          customerType: 'visitor',
          customerId: 'mk-web-1',
          totalAmount: 31_500,
          mobileAmount: 31_500,
          billType: '9',
        },
        context,
        'pos-1',
      ),
    );

    expect(order).toMatchObject({
      posId: 'pos-1',
      clientId: 'order-1',
      buyerType: null,
      buyerId: null,
      totalAmount: 3_150_000,
      billTo: null,
    });

    const company = rowOf(
      convertOrder(
        { id: 'order-2', customerId: 'oldCustomer', billType: '3', registerNumber: '5379415' },
        context,
        'pos-1',
      ),
    );

    expect(company).toMatchObject({
      buyerType: 'customer',
      buyerId: 'coreCustomer',
      billTo: { type: 'company', regNo: '5379415' },
    });

    const { rows, skipped } = convertOrderLines(
      [
        { id: 'item-1', productId: 'product-1', count: 3, unitPrice: 2_000, discountAmount: 500 },
        { id: 'item-2' },
      ],
      'order-1',
      context,
      links.productName,
    );

    expect(skipped).toBe(1);
    expect(rows).toEqual([
      expect.objectContaining({
        id: 'item-1',
        name: 'Cola',
        unitPrice: 200_000,
        discount: 50_000,
        amount: 550_000,
      }),
    ]);
  });
});

describe('officenext Erkhet and eBarimt', () => {
  it('keeps no credentials', () => {
    const settings = rowOf(
      convertErkhetSettings(
        {
          apiKey: 'k',
          apiSecret: 's',
          apiToken: 't',
          getRemainderApiUrl: 'https://erkhet.biz/get-api/',
          productCategoryCode: '7',
        },
        'integration@erxes.io',
        context,
      ),
    );

    expect(settings).toMatchObject({
      enabled: false,
      url: 'https://erkhet.biz',
      apiKey: '',
      apiSecret: '',
      apiToken: '',
      userEmail: 'integration@erxes.io',
      productCategoryCode: '7',
    });

    const log = rowOf(
      convertSyncLog(
        {
          id: 'log-1',
          contentType: 'contacts:customer',
          contentId: 'oldCustomer',
          sendData: {
            action: 'send-customer',
            payload: '{}',
            token: 'secret',
            nested: { apiSecret: 'x', keep: 1 },
          },
          error: 'refused',
        },
        context,
      ),
    );

    expect(log).toMatchObject({
      key: 'officenext/log-1',
      contentType: 'customer',
      contentId: 'coreCustomer',
      action: 'send-customer',
      status: 'failed',
      request: { action: 'send-customer', payload: '{}', nested: { keep: 1 } },
    });

    expect(
      convertSyncLog({ id: 'log-2', contentType: 'core:user', contentId: 'u' }, context),
    ).toEqual({
      skip: 'content type core:user has no place in sales_erkhet_sync_logs',
    });
  });

  it('keeps a city tax rule’s percent and drops its tag filters', () => {
    const converted = convertRule(
      {
        id: 'rule-1',
        kind: 'ctax',
        taxType: 'ctax',
        taxPercent: 1,
        productCategoryIds: ['cat-1'],
        tagIds: ['t'],
      },
      context,
    );

    expect(rowOf(converted)).toMatchObject({
      kind: 'ctax',
      taxType: null,
      taxPercent: 1,
      categoryIds: ['cat-1'],
    });
    expect('notes' in converted && converted.notes).toEqual(['tag filters left out']);
  });
});

describe('officenext teams', () => {
  it('copies live units and skips deleted ones', () => {
    expect(
      rowOf(
        convertTeam(
          { id: 'unit-1', title: 'Sales', supervisorId: 'oldUser' },
          'department',
          context,
        ),
      ),
    ).toMatchObject({
      id: 'unit-1',
      kind: 'department',
      name: 'Sales',
      supervisorId: 'coreUser',
    });

    expect(
      convertTeam({ id: 'unit-2', title: 'Old', status: 'deleted' }, 'branch', context),
    ).toEqual({ skip: 'deleted in old erxes' });
  });
});
