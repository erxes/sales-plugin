import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render } from '~/test/render.ts';
import { TierProgressRow } from '@/loyalty/record/TierProgress.tsx';
import type { TierProgress } from '~/lib/types.ts';

const progress: TierProgress = {
  walletId: 'wallet-1',
  walletName: 'Nomad Beans',
  measure: 'spent',
  tierWindow: 'lifetime',
  tierWindowMonths: null,
  window: { current: { from: null, to: null }, previous: null },
  value: 32_600_000,
  current: 32_600_000,
  previous: null,
  tier: 'silver',
  reached: 'silver',
  next: { key: 'gold', name: 'Gold', threshold: 100_000_000, remaining: 67_400_000 },
};

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

let answerOrganization: () => void = () => undefined;

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      if (new URL(hrefOf(input)).pathname === '/core/v1/organization') {
        await new Promise<void>((done) => (answerOrganization = done));

        return Response.json({ currency: 'MNT' });
      }

      return Response.json({ json: [] });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

const settle = () => act(async () => new Promise((done) => setTimeout(done, 20)));

describe('tier progress on a loyalty account', () => {
  it('waits for the organisation’s currency, then shows what is left for the next tier', async () => {
    await render(<TierProgressRow progress={progress} />);
    await settle();

    expect(document.body.textContent).not.toContain('Gold');

    answerOrganization();
    await settle();

    expect(document.body.textContent).toContain('674,000');
    expect(document.body.textContent).toContain('Gold');
  });
});
