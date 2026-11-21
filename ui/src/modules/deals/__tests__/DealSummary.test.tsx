import { setPluginRuntime } from 'erxes-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { dealOf } from '~/test/deal.ts';
import { click, render } from '~/test/render.ts';
import { DealActions } from '@/deals/record/DealPanel.tsx';
import { DEAL_TYPE } from '@/deals/record/dealRecord.ts';
import { DealSummary } from '@/deals/record/DealSummary.tsx';

/** `deals.move`'s body in oRPC's RPC format. */
const MoveBody = z.object({ json: z.object({ id: z.string(), stageId: z.string() }) });

/** Who may move deals into a stage and on from it; everyone, unless a test says otherwise. */
type Rules = { canMoveMemberIds?: string[]; exitRule?: string; exitMemberIds?: string[] };

const stage = (
  id: string,
  name: string,
  probability: string,
  order: number,
  { canMoveMemberIds = [], exitRule = 'anyone', exitMemberIds = [] }: Rules = {},
) => ({
  id,
  pipelineId: 'pipe-1',
  name,
  order,
  probability,
  color: '#3b82f6',
  archivedAt: null,
  canMoveMemberIds,
  exitRule,
  exitMemberIds,
});

/** Three open stages, then won and lost. */
const STAGES = [
  stage('new', 'New', '10', 0),
  stage('qualified', 'Qualified', '30', 1),
  stage('proposal', 'Proposal', '60', 2),
  stage('won', 'Closed won', 'won', 3),
  stage('lost', 'Closed lost', 'lost', 4),
];

/** Deal `deal-1`, numbered, in `stageId`. */
const dealIn = (stageId: string) =>
  dealOf({
    stageId,
    initialStageId: 'new',
    number: '20261120/0001',
    stageName: STAGES.find((each) => each.id === stageId)?.name ?? '',
  });

let sent: z.infer<typeof MoveBody>['json'][] = [];
let deal = dealIn('qualified');
let stages = STAGES;
let permissions: string[] = [];
let checklists: unknown[] = [];

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

beforeEach(() => {
  sent = [];
  deal = dealIn('qualified');
  stages = STAGES;
  permissions = ['sales.deal.view', 'sales.deal.manage'];
  checklists = [];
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
      const path = new URL(hrefOf(input)).pathname;

      if (path === '/rpc/deals/move') {
        const moved = MoveBody.parse(JSON.parse(await new Response(init?.body).text())).json;

        sent.push(moved);
        deal = dealIn(moved.stageId);

        return Response.json({ json: deal });
      }

      const answers: Record<string, unknown> = {
        '/rpc/me': { userId: 'user-1', permissions, canChange: true },
        '/rpc/deals/get': deal,
        '/rpc/pipelines/get': { id: 'pipe-1', name: 'Sales', paymentTypes: [], stages, labels: [] },
        '/rpc/checklists/list': checklists,
      };

      return Response.json({ json: path in answers ? answers[path] : [] });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

/** A checklist item, checked or not. */
const item = (checked: boolean) => ({ checked });

const steps = () => [
  ...document.querySelectorAll<HTMLButtonElement>('ol[aria-label="Stages"] button'),
];

const renderStrip = async () => {
  await render(<DealSummary contentType={DEAL_TYPE} contentId="deal-1" />);
  await vi.waitFor(() => expect(steps()).toHaveLength(3));
};

/** Which steps are ticked done. */
const ticked = () => steps().map((step) => Boolean(step.querySelector('.tabler-icon-check')));

/** The pipeline's stages with `id`'s rules changed. */
const withRules = (id: string, rules: Rules) =>
  STAGES.map((each) => (each.id === id ? { ...each, ...rules } : each));

describe('the strip over a deal’s tabs', () => {
  it('shows the deal’s stage and the open stages, done up to its own', async () => {
    await renderStrip();

    expect(document.body.textContent).toContain('Qualified');
    expect(steps().map((step) => step.getAttribute('aria-current'))).toEqual([null, 'step', null]);
    expect(ticked()).toEqual([true, true, false]);
  });

  it('moves the deal to the stage clicked', async () => {
    await renderStrip();
    await click(steps()[2]);
    await vi.waitFor(() => expect(sent).toEqual([{ id: 'deal-1', stageId: 'proposal' }]));
    await vi.waitFor(() => expect(steps()[2]?.getAttribute('aria-current')).toBe('step'));

    expect(ticked()).toEqual([true, true, true]);
  });

  it('has every step done once the deal is won', async () => {
    deal = dealIn('won');
    await renderStrip();

    expect(ticked()).toEqual([true, true, true]);
    expect(steps().some((step) => step.hasAttribute('aria-current'))).toBe(false);
  });

  it('has no step done once the deal is lost', async () => {
    deal = dealIn('lost');
    await renderStrip();

    expect(ticked()).toEqual([false, false, false]);
  });

  it('lets a member who may not change deals look, not move', async () => {
    permissions = ['sales.deal.view'];
    await renderStrip();

    expect(steps().every((step) => step.getAttribute('aria-disabled') === 'true')).toBe(true);

    await click(steps()[2]);

    expect(sent).toEqual([]);
  });

  it('locks the stages the deal may not move on to, and says why', async () => {
    stages = withRules('qualified', { exitRule: 'members', exitMemberIds: ['boss'] });
    await renderStrip();

    const why = 'Only some members may move deals on from Qualified';

    expect(steps().map((step) => step.getAttribute('aria-label'))).toEqual([
      `New: ${why}`,
      'Qualified',
      `Proposal: ${why}`,
    ]);
    expect(steps()[2]?.querySelector('.tabler-icon-lock')).not.toBeNull();

    await click(steps()[2]);

    expect(sent).toEqual([]);

    // The stage chip lists the same stages, locked with the same reason.
    await click(
      [...document.querySelectorAll('button')].find((each) =>
        each.textContent?.startsWith('Stage: '),
      ),
    );

    const options = [...document.querySelectorAll('[role="option"]')];

    expect(
      options.map((option) => [option.textContent, option.getAttribute('aria-disabled')]),
    ).toEqual([
      [`New${why}`, 'true'],
      ['Qualified', 'false'],
      [`Proposal${why}`, 'true'],
      [`Closed won${why}`, 'true'],
      [`Closed lost${why}`, 'true'],
    ]);
  });

  it('locks a stage only some members may move deals into', async () => {
    stages = withRules('proposal', { canMoveMemberIds: ['boss'] });
    await renderStrip();

    expect(steps().map((step) => step.getAttribute('aria-label'))).toEqual([
      'Move to New',
      'Qualified',
      'Proposal: Only some members may move deals into Proposal',
    ]);
  });

  it('lets a pipeline manager move a deal on from a stage that keeps it', async () => {
    permissions = [...permissions, 'sales.pipeline.manage'];
    stages = withRules('qualified', { exitRule: 'nobody' });
    await renderStrip();
    await click(steps()[2]);
    await vi.waitFor(() => expect(sent).toEqual([{ id: 'deal-1', stageId: 'proposal' }]));
  });

  it('counts the checklist items done', async () => {
    checklists = [
      { id: 'list-1', items: [item(true), item(false)], checked: 1 },
      { id: 'list-2', items: [item(true), item(true), item(false)], checked: 2 },
    ];
    await renderStrip();
    await vi.waitFor(() =>
      expect(
        document.querySelector('button[aria-label="3 of 5 checklist items done"]')?.textContent,
      ).toBe('3/5'),
    );
  });

  it('shows no count for a deal without checklists', async () => {
    await renderStrip();

    expect(document.body.textContent).not.toContain('checklist items done');
    expect(document.querySelector('button[aria-label$="checklist items done"]')).toBeNull();
  });
});

const button = (name: string) =>
  [...document.querySelectorAll('button')].find((each) => each.textContent === name);

describe('the deal’s header', () => {
  it('shows the number and moves the deal to its pipeline’s won stage', async () => {
    await render(<DealActions contentType={DEAL_TYPE} contentId="deal-1" />);
    await vi.waitFor(() => expect(button('Won')).toBeDefined());

    expect(document.body.textContent).toContain('#20261120/0001');
    expect(button('Lost')?.disabled).toBe(false);

    await click(button('Won'));
    await vi.waitFor(() => expect(sent).toEqual([{ id: 'deal-1', stageId: 'won' }]));
  });

  it('presses the outcome the deal has and offers only those its pipeline has', async () => {
    deal = dealIn('won');
    stages = STAGES.filter((each) => each.probability !== 'lost');
    await render(<DealActions contentType={DEAL_TYPE} contentId="deal-1" />);
    await vi.waitFor(() => expect(button('Won')).toBeDefined());

    expect(button('Won')?.getAttribute('aria-pressed')).toBe('true');
    expect(button('Lost')).toBeUndefined();

    // Pressed, it does nothing.
    await click(button('Won'));

    expect(sent).toEqual([]);
  });

  it('offers no outcome to a member who may not change deals', async () => {
    permissions = ['sales.deal.view'];
    await render(<DealActions contentType={DEAL_TYPE} contentId="deal-1" />);
    await vi.waitFor(() =>
      expect(document.querySelector('button[aria-label="Deal actions"]')).not.toBeNull(),
    );

    expect(button('Won')).toBeUndefined();
    expect(button('Lost')).toBeUndefined();
  });

  it('locks Lost while the won stage keeps its deals, and says why', async () => {
    deal = dealIn('won');
    stages = withRules('won', { exitRule: 'nobody' });
    await render(<DealActions contentType={DEAL_TYPE} contentId="deal-1" />);
    await vi.waitFor(() => expect(button('Lost')).toBeDefined());

    expect(button('Lost')?.disabled).toBe(true);
    expect(button('Lost')?.getAttribute('aria-description')).toBe(
      'Only pipeline managers may move deals on from Closed won',
    );

    await click(button('Lost'));

    expect(sent).toEqual([]);
  });
});
