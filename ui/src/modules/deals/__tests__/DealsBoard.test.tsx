import { act } from 'react';
import { setPluginRuntime } from 'erxes-ui';
import { getI18n } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vite-plus/test';
import { registerTranslations } from '~/i18n/i18n.ts';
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

    expect(spoken()).toContain('Press Space to pick up the item');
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

    expect(description?.textContent).toContain('Press Space to pick up the item');
  });

  it("tells a screen reader how to move a card in the member's language", async () => {
    const i18n = getI18n();

    // Web's Mongolian for erxes-ui's sortable lists.
    i18n.addResourceBundle('mn', 'ui', {
      sort: {
        instructions:
          'Зүйлийг авахын тулд Space, зөөхийн тулд сум товч, буулгахын тулд дахин Space, цуцлахын тулд Escape дарна уу.',
        picked: '{{item}}-г авлаа.',
        over: '{{item}} {{target}} дээр байна.',
        role: 'эрэмбэлэгдэх',
      },
    });
    registerTranslations();
    await i18n.changeLanguage('mn');
    onTestFinished(async () => {
      await i18n.changeLanguage('en');
    });

    await render(
      <DealsBoard pipelineId="pipe-1" labels={[]} filters={{}} onOpen={() => undefined} />,
    );

    const card = await vi.waitFor(() => {
      const button = document.querySelector<HTMLElement>('button[aria-describedby]');

      if (!button?.textContent?.includes('Acme renewal')) throw new Error('No card yet');

      return button;
    });

    expect(card.getAttribute('aria-roledescription')).toBe('эрэмбэлэгдэх');
    expect(spoken()).toContain('Зүйлийг авахын тулд Space');

    await act(async () => {
      card.focus();
      card.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
    });

    // Picked up, then over its own place: the deal and the place by name, in Mongolian.
    await vi.waitFor(() =>
      expect(spoken()).toContain('Acme renewal Lead, Acme renewal-н өмнөх байр дээр байна.'),
    );
  });
});
