import { setPluginRuntime } from 'erxes-ui';
import { act } from 'react';
import { useForm } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { SettingsForm } from '~/components/SettingsPage.tsx';
import { checkWith } from '~/lib/formCheck.ts';
import type { LoyaltyWallet, TierPreview } from '~/lib/types.ts';
import { click, render, typeInto } from '~/test/render.ts';
import { layOutRows, moveByKeys } from '~/test/sortable.ts';
import { TiersSection } from '@/loyalty/settings/TiersSection.tsx';
import {
  type WalletDraft,
  walletDraftOf,
  walletInputOf,
  walletRules,
} from '@/loyalty/settings/walletDraft.ts';

const wallet: LoyaltyWallet = {
  id: 'w1',
  name: 'Points',
  ownerType: 'customer',
  frozenBlocks: 'spending',
  tiers: [
    { key: 'silver', name: 'Silver', order: 0 },
    { key: 'gold', name: 'Gold', order: 1 },
    { key: 'bronze', name: 'Bronze', order: 2, deprecated: true },
  ],
  resetPeriod: 'never',
  resetTierTo: 'keep',
  resetSince: null,
  resetLastBoundary: null,
  expiryMode: 'none',
  expiryMonths: null,
  pendingDays: 0,
  currencyRatio: 100_00,
  pointValue: 1_00,
  earnSegmentId: null,
  spendRules: { minBalance: null, maxShare: null, step: null },
  tierMeasure: null,
  tierWindow: 'lifetime',
  tierWindowMonths: null,
  tierCountsFrom: null,
  tierOnlyUp: false,
  archivedAt: null,
  createdBy: 'user-1',
  createdAt: new Date(),
  updatedAt: new Date(),
  accounts: 0,
};

/** The same wallet with its tiers following money spent over the last 12 months. */
const measured: LoyaltyWallet = {
  ...wallet,
  tiers: [
    { key: 'silver', name: 'Silver', order: 0, threshold: 0 },
    { key: 'gold', name: 'Gold', order: 1, threshold: 500_000 },
  ],
  tierMeasure: 'spent',
  tierWindow: 'rolling',
  tierWindowMonths: 12,
};

const PREVIEW: TierPreview = {
  timeZone: 'UTC',
  window: { current: { from: new Date(2029, 5, 15), to: null }, previous: null },
  tiers: [3, 1],
  untiered: 2,
  total: 6,
  sampled: false,
};

const Body = z.object({ json: z.record(z.string(), z.unknown()) });

/** What the page asked the API, by procedure. */
let asked: { path: string; input: Record<string, unknown> }[] = [];

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

beforeEach(() => {
  asked = [];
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
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(hrefOf(input)).pathname;

      asked.push({
        path,
        input: Body.parse(JSON.parse(await new Response(init?.body).text())).json,
      });

      if (path === '/rpc/loyaltyWallets/previewTiers') return Response.json({ json: PREVIEW });

      return Response.json({ json: { queued: true } });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setPluginRuntime(null);
});

const TiersForm = ({
  onSave,
  saved = wallet,
}: {
  onSave: (values: WalletDraft) => void;
  saved?: LoyaltyWallet;
}) => {
  const form = useForm<WalletDraft>({
    defaultValues: walletDraftOf(saved, 'MNT'),
    resolver: checkWith(walletRules((_key, text) => text)),
  });

  return (
    <SettingsForm form={form} saving={false} onSave={onSave}>
      <TiersSection wallet={saved} currency="MNT" />
    </SettingsForm>
  );
};

const button = (name: string, index = 0) =>
  [...document.querySelectorAll('button')].filter(
    (each) => each.textContent === name || each.getAttribute('aria-label') === name,
  )[index];

const tierBoxes = () => [
  ...document.querySelectorAll<HTMLInputElement>('input[aria-label="Tier name"]'),
];

const thresholdBoxes = () => [
  ...document.querySelectorAll<HTMLInputElement>('input[name$=".threshold"]'),
];

/** Lets the form check and the debounced preview settle. */
const settle = (ms = 0) => act(async () => new Promise((done) => setTimeout(done, ms)));

describe('wallet tiers', () => {
  it('adds, reorders and removes tiers, keeping each kept tier’s key, and names the retired', async () => {
    const onSave = vi.fn<(values: WalletDraft) => void>();

    await render(<TiersForm onSave={onSave} />);

    expect(tierBoxes().map((box) => box.value)).toEqual(['Silver', 'Gold']);
    expect(thresholdBoxes()).toEqual([]);
    expect(document.body.textContent).toContain('Retired: Bronze');

    await typeInto(document.querySelector('input[aria-label="New tier"]'), 'Platinum');
    await click(button('Add tier'));
    expect(tierBoxes().map((box) => box.value)).toEqual(['Silver', 'Gold', 'Platinum']);

    // Platinum goes above Gold, Silver goes, Gold is renamed.
    layOutRows();
    await moveByKeys(button('Move Platinum'), -1);
    expect(tierBoxes().map((box) => box.value)).toEqual(['Silver', 'Platinum', 'Gold']);
    await click(button('Remove Silver'));
    await typeInto(tierBoxes()[1] ?? null, 'Golden');
    await click(button('Save'));
    await settle();

    const saved = onSave.mock.calls[0]?.[0];

    expect(saved && walletInputOf(saved, 'MNT')).toMatchObject({
      tierMeasure: null,
      tiers: [
        { name: 'Platinum', threshold: null },
        { key: 'gold', name: 'Golden', threshold: null },
      ],
    });
  });

  it('turns tiers to follow what members spend, with a threshold each that has to rise', async () => {
    const onSave = vi.fn<(values: WalletDraft) => void>();

    await render(<TiersForm onSave={onSave} />);

    await click(document.querySelector('[role="combobox"]'));
    await click(
      [...document.querySelectorAll('[role="option"]')].find(
        (option) => option.textContent === 'By what they buy over time',
      ),
    );

    expect(thresholdBoxes()).toHaveLength(2);
    expect(document.body.textContent).toContain('Amount spent');
    expect(document.body.textContent).toContain('MNT');

    // Gold at 0 doesn't rise above Silver's blank, which is 0.
    await typeInto(thresholdBoxes()[1] ?? null, '0');
    await click(button('Save'));
    await settle();

    expect(onSave).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Enter more than the tier before it');

    await typeInto(thresholdBoxes()[1] ?? null, '5000');
    await click(button('Save'));
    await settle();

    const saved = onSave.mock.calls[0]?.[0];

    expect(saved && walletInputOf(saved, 'MNT')).toMatchObject({
      tierMeasure: 'spent',
      tierWindow: 'lifetime',
      tierWindowMonths: null,
      tierOnlyUp: false,
      // In the currency's smallest unit.
      tiers: [
        { key: 'silver', name: 'Silver', threshold: null },
        { key: 'gold', name: 'Gold', threshold: 500_000 },
      ],
    });
  });

  it('previews members per tier for the settings as typed, and recalculates a saved wallet', async () => {
    await render(<TiersForm onSave={vi.fn<(values: WalletDraft) => void>()} saved={measured} />);

    expect(thresholdBoxes().map((box) => box.value)).toEqual(['0.00', '5000.00']);

    await settle(500);
    await vi.waitFor(() => expect(document.body.textContent).toContain('Members in each tier'));

    expect(asked.find((each) => each.path === '/rpc/loyaltyWallets/previewTiers')?.input).toEqual(
      expect.objectContaining({
        walletId: 'w1',
        tierMeasure: 'spent',
        tierWindow: 'rolling',
        tierWindowMonths: 12,
        tiers: [
          { key: 'silver', name: 'Silver', threshold: 0 },
          { key: 'gold', name: 'Gold', threshold: 500_000 },
        ],
      }),
    );

    const rows = [...document.querySelectorAll('dl > div')].map((row) =>
      [...row.children].map((cell) => cell.textContent),
    );

    expect(rows).toEqual([
      ['Silver', '3'],
      ['Gold', '1'],
      ['No tier', '2'],
    ]);
    expect(document.body.textContent).toContain('Counting from Jun 15, 2029.');

    await click(button('Recalculate now'));
    await settle();

    expect(
      asked.find((each) => each.path === '/rpc/loyaltyWallets/recalculateTiers')?.input,
    ).toEqual({ id: 'w1' });
  });
});
