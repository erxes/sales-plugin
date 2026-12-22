import { STANDARD_RPC_JSON_SERIALIZER_BUILT_IN_TYPES } from '@orpc/client/standard';
import {
  type DraftExtensionsProps,
  setDraftExtensions,
  setPluginRuntime,
  toIsoDay,
} from 'erxes-ui';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { calendarDay, click, dateField, render, typeInto } from '~/test/render.ts';
import { DealNew } from '@/deals/record/DealNew.tsx';

/** `deals.create`'s body in oRPC's RPC format: the input, and `meta` naming what is a Date. */
const CreateBody = z.object({
  json: z.object({
    name: z.string(),
    conversationProof: z.string().optional(),
    customerId: z.string().nullish(),
    closeDate: z.iso.datetime().nullable(),
  }),
  meta: z.array(z.tuple([z.number(), z.string()])).default([]),
});

let sent: z.infer<typeof CreateBody>[] = [];

/** What happened after Create deal, in order. */
let happened: string[] = [];

/** web's draft sections, as a repair shop's plugin fills one: the car its page opened with. */
const VehicleSection = ({ defaults, onSave }: DraftExtensionsProps) => {
  useEffect(() => {
    onSave('garage:vehicle', async (dealId) => {
      happened.push(`car ${String(defaults.carId)} saved on ${dealId}`);
    });
  }, [defaults, onSave]);

  return <p>Vehicle {String(defaults.carId)}</p>;
};

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

beforeEach(() => {
  sent = [];
  happened = [];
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

      if (href.endsWith('/v1/conversations/dealSource')) {
        const { id } = z.object({ id: z.string() }).parse(await new Response(init?.body).json());

        return Response.json({ conversationProof: `proof for ${id}` });
      }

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
  setDraftExtensions(null);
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

    await click(dateField('Close date'));
    await click(calendarDay(14));

    expect(document.querySelector('[role="grid"]')).toBeNull();
    expect(dateField('Close date')?.textContent).toContain('14');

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

  it('prefills a conversation draft and submits its customer and fresh receipt', async () => {
    const onCreated = vi.fn<(id: string) => void>();
    await render(
      <DealNew
        defaults={{
          pipelineId: 'pipeline-1',
          stageId: 'stage-1',
          conversationId: 'chat-7',
          customerId: 'buyer-1',
          name: 'Two phones',
        }}
        onCancel={vi.fn<() => void>()}
        onCreated={onCreated}
      />,
    );
    expect(document.querySelector<HTMLInputElement>('#deal-name')?.value).toBe('Two phones');
    await click(document.querySelector('button[type="submit"]'));
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledWith('deal-1'));
    expect(sent[0]?.json).toMatchObject({
      name: 'Two phones',
      customerId: 'buyer-1',
      conversationProof: 'proof for chat-7',
    });
  });

  it('saves other plugins’ sections once the deal exists, before the panel shows it', async () => {
    setDraftExtensions(VehicleSection);

    await render(
      <DealNew
        defaults={{ pipelineId: 'pipeline-1', stageId: 'stage-1', carId: 'car-7' }}
        onCancel={vi.fn<() => void>()}
        onCreated={(id) => happened.push(`deal ${id} shown`)}
      />,
    );

    expect(document.body.textContent).toContain('Vehicle car-7');

    await typeInto(document.querySelector('#deal-name'), 'Brake pads');
    await click(document.querySelector('button[type="submit"]'));

    await vi.waitFor(() =>
      expect(happened).toEqual(['car car-7 saved on deal-1', 'deal deal-1 shown']),
    );
    expect(sent[0]?.json.name).toBe('Brake pads');
  });
});
