import { setPluginRuntime } from 'erxes-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { PosCover } from '~/lib/types.ts';
import { click, render } from '~/test/render.ts';
import { CoverDetails } from '@/pos/covers/CoverDetails.tsx';

const at = new Date('2026-11-10T12:00:00Z');

/**
 * A cash-up as the POS hub pushes it, in the smallest unit: 60,000₮ of cash sold and 59,000₮
 * counted by its notes; 45,000₮ by Khan's cards, whose terminal settled once and was asked again.
 */
const cover: PosCover = {
  id: 'cover-1',
  posId: 'pos-1',
  posName: 'Cafe',
  clientId: 'hub-cover-1',
  status: 'confirm',
  beginAt: at,
  endAt: at,
  description: null,
  userId: 'user-1',
  note: null,
  updatedBy: null,
  createdAt: at,
  updatedAt: at,
  details: [
    {
      paidType: 'cash',
      expected: 6_000_000,
      counted: 5_900_000,
      paidSummary: [
        { kind: 'cash', kindOfVal: 1000, value: 4, amount: 400_000 },
        { kind: 'cash', kindOfVal: 5000, value: 3, amount: 1_500_000 },
        { kind: 'cash', kindOfVal: 20_000, value: 2, amount: 4_000_000 },
      ],
      terminalResults: [],
    },
    {
      paidType: 'khaanCard',
      expected: 4_500_000,
      counted: 4_500_000,
      paidSummary: [],
      terminalResults: [
        { id: 'r1', response: '{"total":45000}', createdAt: '2026-11-10T11:58:00.000Z' },
        { id: 'r2', createdAt: '2026-11-10T11:59:00.000Z' },
      ],
    },
  ],
};

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

beforeEach(() => {
  setPluginRuntime({
    session: async () => ({
      token: 't',
      expiresAt: '2999-01-01T00:00:00Z',
      apiUrl: 'http://api.test',
    }),
    subscribe: () => () => undefined,
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) =>
      Response.json(
        hrefOf(input).endsWith('/core/v1/organization')
          ? {
              id: 'org-1',
              subdomain: 'cafe',
              name: 'Cafe LLC',
              country: null,
              currency: 'MNT',
              createdAt: '2026-01-01T00:00:00Z',
            }
          : { json: null },
      ),
    ),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

/** The cells of the row that starts with `label`. */
const rowOf = (page: Element, label: string) =>
  [...page.querySelectorAll('tr')]
    .find((row) => row.cells[0]?.textContent === label)
    ?.textContent?.replace(label, '');

describe('CoverDetails', () => {
  it('shows what the hub sent: each type’s sales, count and difference, in money', async () => {
    const page = await render(
      <CoverDetails cover={cover} paymentTypes={[{ type: 'khaanCard', title: 'Khan card' }]} />,
    );

    await vi.waitFor(() => expect(page.textContent).toContain('60,000.00'));

    // 6,000,000 in the smallest unit is MNT 60,000.00: sold, counted, then what is missing.
    expect(rowOf(page, 'Cash')).toMatch(/60,000\.00.*59,000\.00.*1,000\.00/);
    // A type with no notes still shows what was counted of it.
    expect(rowOf(page, 'Khan card')).toMatch(/45,000\.00.*45,000\.00.*0\.00/);
    expect(rowOf(page, 'Total')).toMatch(/105,000\.00.*104,000\.00.*1,000\.00/);

    // The notes: two of 20,000 make 40,000.00.
    expect(rowOf(page, '20,000')).toMatch(/^2.*40,000\.00/);
  });

  it('keeps each terminal settlement as the bank answered, and says which never did', async () => {
    const page = await render(
      <CoverDetails cover={cover} paymentTypes={[{ type: 'khaanCard', title: 'Khan card' }]} />,
    );

    await click(
      [...page.querySelectorAll('button')].find((button) =>
        button.textContent?.includes('Khan card: 2 terminal settlements'),
      ),
    );

    const answer = page.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Khan card settlement 1"]',
    );

    expect(answer?.value).toBe('{\n  "total": 45000\n}');
    expect(page.textContent).toContain('The terminal has not answered');
  });
});
