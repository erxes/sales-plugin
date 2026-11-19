import { act } from 'react';
import { useForm } from 'react-hook-form';
import { describe, expect, it, vi } from 'vite-plus/test';
import { SettingsForm } from '~/components/SettingsPage.tsx';
import type { LoyaltyWallet } from '~/lib/types.ts';
import { click, render, typeInto } from '~/test/render.ts';
import { TiersSection } from '@/loyalty/settings/TiersSection.tsx';
import { type WalletDraft, walletDraftOf, walletInputOf } from '@/loyalty/settings/walletDraft.ts';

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
  archivedAt: null,
  createdBy: 'user-1',
  createdAt: new Date(),
  updatedAt: new Date(),
  accounts: 0,
};

const TiersForm = ({ onSave }: { onSave: (values: WalletDraft) => void }) => {
  const form = useForm<WalletDraft>({
    defaultValues: walletDraftOf(wallet, 'MNT'),
  });

  return (
    <SettingsForm form={form} saving={false} onSave={onSave}>
      <TiersSection wallet={wallet} />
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

describe('wallet tiers', () => {
  it('adds, reorders and removes tiers, keeping each kept tier’s key, and names the retired', async () => {
    const onSave = vi.fn<(values: WalletDraft) => void>();

    await render(<TiersForm onSave={onSave} />);

    expect(tierBoxes().map((box) => box.value)).toEqual(['Silver', 'Gold']);
    expect(document.body.textContent).toContain('Retired: Bronze');

    await click(button('Add tier'));
    await typeInto(tierBoxes()[2] ?? null, 'Platinum');
    // Platinum goes above Gold, Silver goes, Gold is renamed.
    await click(button('Move up', 2));
    await click(button('Remove', 0));
    await typeInto(tierBoxes()[1] ?? null, 'Golden');
    await click(button('Save'));
    await act(async () => new Promise((done) => setTimeout(done, 0)));

    const saved = onSave.mock.calls[0]?.[0];

    expect(saved && walletInputOf(saved, 'MNT').tiers).toEqual([
      { name: 'Platinum' },
      { key: 'gold', name: 'Golden' },
    ]);
  });
});
