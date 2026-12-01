import { createRequire } from 'node:module';
import * as salesDnd from '@dnd-kit/core';
import { act } from 'react';
import { setPluginRuntime, useSortList, useSortRoleDescription } from 'erxes-ui';
import { getI18n } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vite-plus/test';
import { registerTranslations } from '~/i18n/i18n.ts';
import { render } from '~/test/render.ts';
import { DealsBoard } from '@/deals/DealsBoard.tsx';

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

/** Anyone may move deals into the stage and on from it. */
const OPEN = { canMoveMemberIds: [], exitRule: 'anyone', exitMemberIds: [] };

const LEAD = { id: 'stage-lead', name: 'Lead', color: '#3b82f6', dealCount: 1, amounts: [] };
const WON = { id: 'stage-won', name: 'Won', color: '#22c55e', dealCount: 0, amounts: [] };

let stages: object[] = [];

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
  stages = [
    { ...LEAD, ...OPEN },
    { ...WON, ...OPEN },
  ];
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

      if (href.endsWith('/rpc/stages/list')) return Response.json({ json: stages });

      if (href.endsWith('/rpc/me')) {
        return Response.json({
          json: {
            userId: 'user-1',
            permissions: ['sales.deal.view', 'sales.deal.manage'],
            canChange: true,
          },
        });
      }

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

/** Web's Mongolian for erxes-ui's sortable lists: keys for Sales' cards, a pointer for core's tabs. */
const MN_SORT = {
  instructions:
    'Зүйлийг авахын тулд Space, зөөхийн тулд сум товч, буулгахын тулд дахин Space, цуцлахын тулд Escape дарна уу.',
  pointer:
    'Байрлалыг нь өөрчлөхдөө хулганаар чирэх, эсвэл мэдрэгч дэлгэц дээр удаан дараад чирнэ үү.',
};

/** Switches the page to Mongolian, as web does for a member who reads it, until the test ends. */
const speakMongolian = async () => {
  const i18n = getI18n();

  i18n.addResourceBundle('mn', 'ui', {
    sort: {
      instructions: MN_SORT.instructions,
      'pointer-instructions': MN_SORT.pointer,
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
};

/** Whether a module has every export `like` has. */
const hasExportsOf = <T extends object>(like: T, module: unknown): module is T =>
  typeof module === 'object' && module !== null && Object.keys(like).every((key) => key in module);

/**
 * Web's copy of dnd-kit. dnd-kit isn't shared, so web and Sales each bundle one, and each counts
 * its ids from 0. It loads past the module cache; React, which they share, stays one copy.
 */
const loadWebDnd = () => {
  const require = createRequire(import.meta.url);
  const cached = Object.keys(require.cache).filter((path) => path.includes('/@dnd-kit/'));
  const kept = cached.map((path) => [path, require.cache[path]] as const);

  for (const path of cached) Reflect.deleteProperty(require.cache, path);

  try {
    const dnd: unknown = require('@dnd-kit/core');

    if (!hasExportsOf(salesDnd, dnd)) throw new Error('dnd-kit did not load again');

    return dnd;
  } finally {
    for (const [path, module] of kept) require.cache[path] = module;
  }
};

const webDnd = loadWebDnd();

const CoreTab = ({ id }: { id: string }) => {
  const { attributes, listeners, setNodeRef } = webDnd.useDraggable({
    id,
    attributes: { roleDescription: useSortRoleDescription() },
  });

  return (
    <button type="button" ref={setNodeRef} {...attributes} {...listeners}>
      {id}
    </button>
  );
};

/** Core's tab bar as web draws it: its own dnd-kit, erxes-ui's list hook, moved by pointer. */
const CoreTabBar = ({ tabs }: { tabs: string[] }) => (
  <webDnd.DndContext {...useSortList(String, { pointer: true })}>
    {tabs.map((id) => (
      <CoreTab key={id} id={id} />
    ))}
  </webDnd.DndContext>
);

/** A stage's column on the board, by the stage's name. */
const column = (name: string) => document.querySelector(`section[aria-label="${name}"]`);

const buttonNamed = (name: string) =>
  [...document.querySelectorAll('button')].find((button) => button.textContent?.includes(name));

/** The id of what describes an element, and the text a screen reader reads from it. */
const describedBy = (element: Element | undefined) => {
  const id = element?.getAttribute('aria-describedby') ?? '';

  return { id, text: document.getElementById(id)?.textContent };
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

  it("describes its cards with its own Mongolian instructions, beside core's tab bar", async () => {
    await speakMongolian();

    await render(
      <>
        <CoreTabBar tabs={['Contacts', 'Inbox']} />
        <DealsBoard pipelineId="pipe-1" labels={[]} filters={{}} onOpen={() => undefined} />
      </>,
    );

    const card = await vi.waitFor(() => {
      const button = buttonNamed('Acme renewal');

      if (!button) throw new Error('No card yet');

      return button;
    });

    const tab = describedBy(buttonNamed('Contacts'));
    const own = describedBy(card);

    expect(tab.text).toBe(MN_SORT.pointer);
    expect(own.id).not.toBe(tab.id);
    expect(own.text).toBe(MN_SORT.instructions);
  });

  it("tells a screen reader how to move a card in the member's language", async () => {
    await speakMongolian();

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

  it('says why a stage refuses the card being dragged, and only while it drags', async () => {
    stages = [
      { ...LEAD, ...OPEN },
      { ...WON, ...OPEN, canMoveMemberIds: ['boss'] },
    ];

    await render(
      <DealsBoard pipelineId="pipe-1" labels={[]} filters={{}} onOpen={() => undefined} />,
    );

    const card = await vi.waitFor(() => {
      const button = buttonNamed('Acme renewal');

      if (!button) throw new Error('No card yet');

      return button;
    });

    const why = 'Only some members may move deals into Won';

    expect(column('Won')?.textContent).not.toContain(why);

    await act(async () => {
      card.focus();
      card.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
    });

    await vi.waitFor(() => expect(column('Won')?.textContent).toContain(why));
    expect(column('Lead')?.textContent).not.toContain(why);
  });

  it('folds a stage to a strip that loads no deals, and keeps it folded until it unfolds', async () => {
    const board = (
      <DealsBoard pipelineId="pipe-fold" labels={[]} filters={{}} onOpen={() => undefined} />
    );

    await render(board);
    await vi.waitFor(() => expect(buttonNamed('Acme renewal')).toBeDefined());

    await act(async () => {
      document.querySelector<HTMLButtonElement>('button[aria-label="Fold Lead"]')?.click();
    });

    const unfold = document.querySelector<HTMLButtonElement>('button[aria-label="Unfold Lead"]');

    expect(unfold?.getAttribute('aria-expanded')).toBe('false');
    expect(column('Lead')?.textContent).toContain('1');
    expect(buttonNamed('Acme renewal')).toBeUndefined();

    // The board drawn again (another visit) keeps the stage folded.
    await render(board);
    expect(document.querySelector('button[aria-label="Unfold Lead"]')).not.toBeNull();

    await act(async () => {
      document.querySelector<HTMLButtonElement>('button[aria-label="Unfold Lead"]')?.click();
    });

    await vi.waitFor(() => expect(buttonNamed('Acme renewal')).toBeDefined());
  });
});
