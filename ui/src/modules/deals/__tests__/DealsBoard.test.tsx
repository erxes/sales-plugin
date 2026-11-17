import { act } from 'react';
import { setPluginRuntime } from 'erxes-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render } from '~/test/render.ts';
import { DealsBoard } from '@/deals/DealsBoard.tsx';

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

const STAGES = [
  { id: 'stage-lead', name: 'Lead', color: '#3b82f6', dealCount: 1, amounts: [] },
  { id: 'stage-won', name: 'Won', color: '#22c55e', dealCount: 0, amounts: [] },
];

const DEAL = {
  id: 'deal-1',
  name: 'Acme renewal',
  number: null,
  stageId: 'stage-lead',
  totalAmount: 0,
  currency: 'MNT',
  priority: null,
  assignedUserIds: [],
  labelIds: [],
  fileIds: [],
  customerId: null,
  companyId: null,
  startDate: null,
  closeDate: null,
  isComplete: false,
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
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const href = hrefOf(input);

      if (href.endsWith('/rpc/stages/list')) return Response.json({ json: STAGES });

      if (href.endsWith('/rpc/deals/list')) {
        const body = await new Response(init?.body).text();
        const items = body.includes('"stage-lead"') ? [DEAL] : [];

        return Response.json({ json: { items, nextCursor: null } });
      }

      return Response.json({ json: [] });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

/** What the board tells a screen reader: what describes its controls, and its live announcements. */
const spoken = () => {
  const described = [...document.querySelectorAll('[aria-describedby]')].map((element) =>
    document.getElementById(element.getAttribute('aria-describedby') ?? ''),
  );

  return [...new Set([...described, ...document.querySelectorAll('[aria-live]')])]
    .map((element) => element?.textContent ?? '')
    .join(' ');
};

describe('DealsBoard', () => {
  it('tells a screen reader which deal it picked up, by name', async () => {
    await render(
      <DealsBoard pipelineId="pipe-1" labels={[]} filters={{}} onOpen={() => undefined} />,
    );

    const card = await vi.waitFor(() => {
      const button = [...document.querySelectorAll('button')].find((each) =>
        each.textContent?.includes('Acme renewal'),
      );

      if (!button) throw new Error('No card yet');

      return button;
    });

    expect(spoken()).toContain('deal');
    expect(spoken()).not.toContain('draggable item');

    await act(async () => {
      card.focus();
      card.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
    });

    await vi.waitFor(() => expect(spoken()).toContain('Acme renewal'));
    expect(spoken()).not.toContain('deal-1');
  });

  it("describes its cards with its own instructions, beside core's drag lists", async () => {
    // Core's tab bar and lists bundle their own dnd-kit, whose ids count from DndDescribedBy-0.
    for (let index = 0; index < 20; index += 1) {
      const core = document.createElement('div');

      core.id = `DndDescribedBy-${String(index)}`;
      core.textContent = 'Core tabs';
      document.body.append(core);
    }

    await render(
      <DealsBoard pipelineId="pipe-1" labels={[]} filters={{}} onOpen={() => undefined} />,
    );

    const card = await vi.waitFor(() => {
      const button = document.querySelector('button[aria-describedby]');

      if (!button?.textContent?.includes('Acme renewal')) throw new Error('No card yet');

      return button;
    });

    const description = document.getElementById(card.getAttribute('aria-describedby') ?? '');

    expect(description?.textContent).toContain('To move a deal');
  });
});
