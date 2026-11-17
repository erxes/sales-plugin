import { setPluginRuntime, Sidebar } from 'erxes-ui';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render } from '~/test/render.ts';
import { SalesSidebar } from '~/layout/SalesSidebar.tsx';

/** How the boards list answers: never (still loading) or with a server error. */
let boards: 'pending' | 'failed' = 'pending';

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
    vi.fn(async (input: RequestInfo | URL) => {
      const href = hrefOf(input);

      if (href.endsWith('/rpc/boards/list')) {
        if (boards === 'pending') return new Promise<Response>(() => undefined);

        return Response.json({ json: { message: 'down' } }, { status: 500 });
      }

      if (href.endsWith('/rpc/me')) {
        return Response.json({ json: { userId: 'u1', canChange: true, permissions: [] } });
      }

      return Response.json({ json: [] });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

/** What each sidebar list holds directly; a list may hold only list items. */
const listChildren = () =>
  [...document.querySelectorAll('ul')].flatMap((list) =>
    [...list.children].map((child) => child.tagName),
  );

const renderSidebar = () =>
  render(
    <MemoryRouter>
      <Sidebar.Provider>
        <SalesSidebar />
      </Sidebar.Provider>
    </MemoryRouter>,
  );

describe('SalesSidebar', () => {
  it('keeps list items in its lists while the boards load', async () => {
    boards = 'pending';
    await renderSidebar();

    await vi.waitFor(() => expect(document.querySelector('.animate-pulse')).not.toBeNull());
    expect(listChildren().filter((tag) => tag !== 'LI')).toEqual([]);
  });

  it('keeps list items in its lists when the boards fail', async () => {
    boards = 'failed';
    await renderSidebar();

    await vi.waitFor(() => expect(document.body.textContent).toContain('Boards did not load'));
    expect(listChildren().filter((tag) => tag !== 'LI')).toEqual([]);
  });
});
