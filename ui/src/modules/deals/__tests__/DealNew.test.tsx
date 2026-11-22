import { STANDARD_RPC_JSON_SERIALIZER_BUILT_IN_TYPES } from '@orpc/client/standard';
import { setPluginRuntime, toIsoDay } from 'erxes-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { calendarDay, click, render, typeInto } from '~/test/render.ts';
import { DealNew } from '@/deals/record/DealNew.tsx';

/** `deals.create`'s body in oRPC's RPC format: the input, and `meta` naming what is a Date. */
const CreateBody = z.object({
  json: z.object({ name: z.string(), closeDate: z.iso.datetime().nullable() }),
  meta: z.array(z.tuple([z.number(), z.string()])).default([]),
});

let sent: z.infer<typeof CreateBody>[] = [];

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

beforeEach(() => {
  sent = [];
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

      if (href.endsWith('/core/v1/auth/me')) return Response.json({ user: { id: 'user-1' } });

      if (href.includes('/rpc/stages/list')) {
        return Response.json({ json: [{ id: 'stage-1', name: 'Open', archivedAt: null }] });
      }

      if (!href.endsWith('/rpc/deals/create')) return Response.json({ json: [] });

      sent.push(CreateBody.parse(JSON.parse(await new Response(init?.body).text())));

      return Response.json({ json: { id: 'deal-1' } });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

/** Found by its name each time: the popover's trigger is a new button once first pressed. */
const closeDate = () =>
  [...document.querySelectorAll('button[aria-labelledby]')].find((button) => {
    const [label] = button.getAttribute('aria-labelledby')?.split(' ') ?? [];

    return document.getElementById(label ?? '')?.textContent === 'Close date';
  });

describe('DealNew', () => {
  it('sends the close date picked in the draft as a Date on that local day', async () => {
    const onCreated = vi.fn<(id: string) => void>();
    const today = new Date();

    await render(
      <DealNew
        defaults={{ pipelineId: 'pipeline-1', stageId: 'stage-1' }}
        onCancel={vi.fn<() => void>()}
        onCreated={onCreated}
      />,
    );

    await typeInto(document.querySelector('#deal-name'), 'Two phones');

    await click(closeDate());
    await click(calendarDay(14));

    expect(document.querySelector('[role="grid"]')).toBeNull();
    expect(closeDate()?.textContent).toContain('14');

    await click(document.querySelector('button[type="submit"]'));
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledWith('deal-1'));

    const [body] = sent;
    const picked = new Date(body?.json.closeDate ?? 0);

    expect(body?.json.name).toBe('Two phones');
    expect(body?.meta).toContainEqual([
      STANDARD_RPC_JSON_SERIALIZER_BUILT_IN_TYPES.DATE,
      'closeDate',
    ]);
    expect(toIsoDay(picked)).toBe(toIsoDay(new Date(today.getFullYear(), today.getMonth(), 14)));
  });
});
