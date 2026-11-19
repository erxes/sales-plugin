import { describe, expect, it } from 'vite-plus/test';
import { convertDeal } from '../deals.ts';
import { CARD_BOARDS, convertPipeline, convertStage, NO_STAGE } from '../pipelines.ts';
import { context, links, rowOf } from './fixtures.ts';

describe('officenext deals', () => {
  it('keeps the id, maps people and fields, and moves money to the smallest unit', () => {
    const converted = convertDeal(
      {
        id: 'deal-1',
        stageId: 'stage-1',
        name: '  Big order ',
        priority: 'Medium',
        status: 'archived',
        userId: 'oldUser',
        assignedUserIds: ['oldUser', 'oldUser', ''],
        labelIds: ['label-1'],
        tagIds: ['tag-1'],
        customFieldsData: [
          { field: 'oldField', value: 'old' },
          { field: 'blank', value: '' },
        ],
        propertiesData: { oldField: 'new', other: 5 },
        paymentsData: { cash: { amount: 1500.5, currency: 'MNT' } },
        productsData: [
          {
            id: '0.12',
            productId: 'product-1',
            quantity: 2,
            unitPrice: 1000,
            amount: 2000,
            tickUsed: true,
          },
          { id: '0.34', name: 'Setup', quantity: 1, unitPrice: 500, amount: 500, tickUsed: false },
          {},
        ],
        createdAt: new Date('2024-01-02T00:00:00Z'),
        modifiedAt: new Date('2024-02-03T00:00:00Z'),
      },
      context,
      links,
    );

    const { deal, lines } = rowOf(converted);

    expect(deal).toMatchObject({
      id: 'deal-1',
      orgId: 'org-1',
      stageId: 'stage-1',
      name: 'Big order',
      priority: 'normal',
      createdBy: 'coreUser',
      assignedUserIds: ['coreUser'],
      labelIds: ['label-1', 'tag-1/pipe-1'],
      customerId: 'coreCustomer',
      relations: [{ dealId: 'deal-2' }],
      properties: { coreField: 'new', other: 5 },
      payments: { cash: 150_050 },
      totalAmount: 200_000,
      unusedAmount: 50_000,
      currency: 'MNT',
      archivedAt: new Date('2024-02-03T00:00:00Z'),
    });

    expect(lines).toEqual([
      expect.objectContaining({
        id: 'deal-1/0.12',
        name: 'Cola',
        unitPrice: 100_000,
        amount: 200_000,
        used: true,
      }),
      expect.objectContaining({
        id: 'deal-1/0.34',
        name: 'Setup',
        productId: null,
        amount: 50_000,
        used: false,
      }),
    ]);
  });

  it('places a deal with no known stage on the no-stage board and skips empty documents', () => {
    const placed = convertDeal(
      { id: 'deal-3', name: 'Car service', stageId: 'gone' },
      context,
      links,
    );

    expect(rowOf(placed).deal.stageId).toBe(NO_STAGE.stageId);
    expect('notes' in placed && placed.notes).toContain(
      'stage not imported: placed in Deals without a stage',
    );

    expect(
      convertDeal({ id: 'deal-4', productsData: [{}], customFieldsData: [] }, context, links),
    ).toEqual({
      skip: 'empty document: no stage, name, description, products or field values',
    });

    expect(
      convertDeal({ id: 'deal-5', stageId: 'stage-1', priority: 'Urgent!' }, context, links),
    ).toEqual({
      skip: 'unknown priority Urgent!',
    });
  });
});

describe('officenext pipelines', () => {
  it('names a merged board’s pipelines after it and reads the old counter', () => {
    const pipeline = rowOf(
      convertPipeline(
        { id: 'pipe-p', name: 'Imports', lastNum: '2025_0122', numberSize: '4', isCheckUser: true },
        context,
        { boardId: CARD_BOARDS.purchase.id, boardName: 'Donation' },
      ),
    );

    expect(pipeline).toMatchObject({
      boardId: 'officenext-purchases',
      name: 'Donation · Imports',
      lastNumber: 122,
      numberSize: 4,
      onlyOwnDeals: true,
    });
  });

  it('maps probabilities and refuses unknown ones', () => {
    expect(
      rowOf(convertStage({ id: 's1', pipelineId: 'p', probability: '30%' }, context)).probability,
    ).toBe('30');
    expect(
      rowOf(convertStage({ id: 's2', pipelineId: 'p', probability: 'Resolved' }, context))
        .probability,
    ).toBe('won');
    expect(rowOf(convertStage({ id: 's3', pipelineId: 'p' }, context)).probability).toBe('10');
    expect(convertStage({ id: 's4', pipelineId: 'p', probability: '55%' }, context)).toEqual({
      skip: 'unknown probability 55%',
    });
  });
});
