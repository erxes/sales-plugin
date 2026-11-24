import { setPluginRuntime } from 'erxes-ui';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { type PaymentChoice, PaymentsCard } from '~/components/PaymentsCard.tsx';
import { click, render } from '~/test/render.ts';

const OPTIONS = {
  gateways: [
    { id: 'g-qpay', key: 'qpay', name: 'QPay main', integrationName: 'QPay', pays: 'bank-qr' },
    { id: 'g-card', key: 'golomt', name: 'Card', integrationName: 'Golomt', pays: 'card' },
  ],
  ebarimtConfigs: [
    { id: 'e-main', name: 'Main shop', isDefault: true, status: 'active' },
    { id: 'e-old', name: 'Old branch', isDefault: false, status: 'disabled' },
  ],
};

const Saved = z.object({ gatewayIds: z.array(z.string()), ebarimtId: z.string().nullable() });

let options: unknown = OPTIONS;
let saves: PaymentChoice[] = [];

beforeEach(() => {
  options = OPTIONS;
  saves = [];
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
    vi.fn(async () => Response.json({ json: options })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

const settle = () => act(async () => new Promise((done) => setTimeout(done, 20)));

/** The card, saving through a call that takes a moment, as the API does. */
const card = async (saved: PaymentChoice, canChange = true) => {
  await render(
    <MemoryRouter>
      <PaymentsCard
        saved={saved}
        scope="sales-payments:test"
        canChange={canChange}
        save={async (choice) => {
          await new Promise((done) => setTimeout(done, 5));
          saves.push(Saved.parse(choice));
        }}
        onSaved={async () => undefined}
      />
    </MemoryRouter>,
  );
  await settle();
};

const checkbox = (name: string) =>
  document.querySelector<HTMLElement>(`[role="checkbox"][aria-label="${name}"]`);

const arrow = (name: string) => document.querySelector<HTMLElement>(`button[aria-label="${name}"]`);

/** Each gateway row, top to bottom: its name, and its place once ticked, as read out. */
const rows = () =>
  [...document.querySelectorAll('li')].map((row) =>
    [
      row.querySelector('[role="checkbox"]')?.getAttribute('aria-label'),
      /Shown \d+ of \d+/.exec(row.textContent)?.[0],
    ]
      .filter(Boolean)
      .join(': '),
  );

describe('the payments card', () => {
  it('saves each tick at once and in order, never moving a row', async () => {
    await card({ gatewayIds: [], ebarimtId: null });

    expect(document.body.textContent).toContain('None picked: the organisation’s default gateway.');

    await click(checkbox('Card'));
    await click(checkbox('QPay main'));
    await settle();

    expect(saves).toEqual([
      { gatewayIds: ['g-card'], ebarimtId: null },
      { gatewayIds: ['g-card', 'g-qpay'], ebarimtId: null },
    ]);
    // Rows stay in core's order; each ticked one shows its place in the seller's.
    expect(rows()).toEqual(['QPay main: Shown 2 of 2', 'Card: Shown 1 of 2']);
    expect(checkbox('Card')?.getAttribute('aria-checked')).toBe('true');
  });

  it('changes the order only by the arrows', async () => {
    await card({ gatewayIds: ['g-card', 'g-qpay'], ebarimtId: null });

    expect(arrow('Move Card up')?.hasAttribute('disabled')).toBe(true);

    await click(arrow('Move QPay main up'));
    await settle();

    expect(saves).toEqual([{ gatewayIds: ['g-qpay', 'g-card'], ebarimtId: null }]);
    expect(rows()).toEqual(['QPay main: Shown 1 of 2', 'Card: Shown 2 of 2']);
  });

  it('warns when the chosen eBarimt config is off, and ignores ids core no longer has', async () => {
    await card({ gatewayIds: ['g-gone', 'g-qpay'], ebarimtId: 'e-old' });

    expect(document.body.textContent).toContain(
      'This eBarimt config is turned off: no receipts are issued.',
    );

    await click(checkbox('Card'));
    await settle();

    expect(saves).toEqual([{ gatewayIds: ['g-qpay', 'g-card'], ebarimtId: 'e-old' }]);
  });

  it('says where to connect a gateway or add a config when core has none', async () => {
    options = { gateways: [], ebarimtConfigs: [] };
    await card({ gatewayIds: [], ebarimtId: null }, false);

    expect(document.body.textContent).toContain(
      'No payment accounts yet. Connect one in Settings › Integrations.',
    );
    expect(document.body.textContent).toContain(
      'No eBarimt config yet. Add one in Settings › eBarimt.',
    );
    expect(document.querySelector('a[href="/settings/integrations/ebarimt"]')).not.toBeNull();
  });
});
