import { setPluginRuntime } from 'erxes-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render } from '~/test/render.ts';
import { StageHistory } from '@/deals/record/StageHistory.tsx';

/** A stage the deal entered, as `deals.stageHistory` answers. */
const entry = (
  id: string,
  createdAt: string,
  stage: { id: string; name: string; probability: string },
  from: { id: string; name: string } | null,
  movedBy: string | null = 'user-1',
) => ({
  id,
  dealId: 'deal-1',
  fromStageId: from?.id ?? null,
  fromStageName: from?.name ?? null,
  stageId: stage.id,
  stageName: stage.name,
  probability: stage.probability,
  pipelineId: 'pipe-1',
  pipelineName: 'Sales',
  movedBy,
  createdAt,
});

const NEW = { id: 'new', name: 'New', probability: '10' };
const WON = { id: 'won', name: 'Won', probability: 'won' };
const LOST = { id: 'lost', name: 'Lost', probability: 'lost' };

let history: ReturnType<typeof entry>[] = [];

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
      const path = new URL(hrefOf(input)).pathname;

      return Response.json({ json: path === '/rpc/deals/stageHistory' ? history : [] });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

/** Each entry as a member reads it. */
const rows = async () => {
  await render(<StageHistory dealId="deal-1" />);

  return vi.waitFor(() => {
    const items = [...document.querySelectorAll('ol[aria-label="Stage history"] > li')];

    if (!items.length) throw new Error('No history yet');

    return items.map((item) => item.textContent ?? '');
  });
};

describe("a deal's stage history", () => {
  it('shows where the deal was made, each move, won, lost and reopened, and the time in each', async () => {
    history = [
      entry('h1', '2026-11-01T00:00:00Z', NEW, null),
      entry('h2', '2026-11-03T00:00:00Z', WON, NEW),
      entry('h3', '2026-11-03T05:00:00Z', LOST, WON, 'user-2'),
      entry('h4', '2026-11-03T05:30:00Z', NEW, LOST, 'user-2'),
    ];

    const [made, won, lost, reopened] = await rows();

    expect(made).toMatch(/^Created in New.*Stayed 2d/);
    expect(won).toMatch(/^New → WonWon.*Stayed 5h/);
    expect(lost).toMatch(/^Won → LostLost.*Stayed 30m/);
    expect(reopened).toMatch(/^Lost → NewReopened.*so far/);
  });

  it('starts a deal made before the history began where it stood', async () => {
    history = [entry('h1', '2026-11-01T00:00:00Z', WON, null, null)];

    const [first] = await rows();

    expect(first).toMatch(/^Entered WonWon.*so far/);
  });
});
