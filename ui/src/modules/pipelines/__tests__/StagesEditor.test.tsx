import { setPluginRuntime } from 'erxes-ui';
import { act } from 'react';
import { useForm } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { SettingsForm } from '~/components/SettingsPage.tsx';
import { click, render, typeInto } from '~/test/render.ts';
import { layOutRows, moveByKeys } from '~/test/sortable.ts';
import type { PipelineDraft } from '@/pipelines/pipelineDraft.ts';
import { StagesEditor } from '@/pipelines/StagesEditor.tsx';

type Stage = NonNullable<PipelineDraft['stages']>[number];

const stage = (id: string, name: string, probability: Stage['probability']): Stage => ({
  id,
  name,
  probability,
  color: '#3b82f6',
  visibility: 'public',
  memberIds: [],
  departmentIds: [],
  canMoveMemberIds: [],
  canEditMemberIds: [],
  exitRule: 'anyone',
  exitMemberIds: [],
  code: null,
  age: null,
  defaultTick: true,
});

/** A pipeline of three stages, none with rules yet. */
const draft: PipelineDraft = {
  id: 'pipe-1',
  name: 'Sales',
  stages: [stage('new', 'New', '10'), stage('won', 'Won', 'won'), stage('lost', 'Lost', 'lost')],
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
    vi.fn(async (input: RequestInfo | URL) =>
      String(input instanceof Request ? input.url : input).endsWith('/core/v1/auth/me')
        ? Response.json({ user: { id: 'user-1' } })
        : Response.json({ json: [], data: [] }),
    ),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setPluginRuntime(null);
});

const StagesForm = ({ onSave }: { onSave: (values: PipelineDraft) => void }) => {
  const form = useForm<PipelineDraft>({ defaultValues: draft });

  return (
    <SettingsForm form={form} saving={false} onSave={onSave}>
      <StagesEditor />
    </SettingsForm>
  );
};

const button = (name: string) =>
  [...document.querySelectorAll('button')].find(
    (each) => each.textContent === name || each.getAttribute('aria-label') === name,
  );

/** A button in a stage's row, found by the stage's drag handle. */
const buttonInRow = (stageName: string, text: string) =>
  [
    ...(document
      .querySelector(`[aria-label="Move ${stageName}"]`)
      ?.closest('.sortable')
      ?.querySelectorAll('button') ?? []),
  ].find((each) => each.textContent === text);

const names = () =>
  [...document.querySelectorAll<HTMLInputElement>('input[name$=".name"]')].map((box) => box.value);

const save = async (onSave: ReturnType<typeof vi.fn<(values: PipelineDraft) => void>>) => {
  await click(button('Save'));
  await act(async () => new Promise((done) => setTimeout(done, 0)));

  return onSave.mock.calls.at(-1)?.[0];
};

describe("a pipeline's stages", () => {
  it('reorders by dragging, adds at the end and keeps a won stage’s deals closed', async () => {
    const onSave = vi.fn<(values: PipelineDraft) => void>();

    await render(<StagesForm onSave={onSave} />);

    expect(names()).toEqual(['New', 'Won', 'Lost']);
    // Won and lost stages anyone may reopen say so, with the way to stop it.
    expect(document.body.textContent).toContain('Anyone can reopen its won deals');
    expect(document.body.textContent).toContain('Anyone can reopen its lost deals');

    layOutRows();
    await moveByKeys(button('Move Lost'), -1);
    expect(names()).toEqual(['New', 'Lost', 'Won']);

    await typeInto(document.querySelector('input[aria-label="New stage"]'), 'Proposal');
    await click(button('Add stage'));
    expect(names()).toEqual(['New', 'Lost', 'Won', 'Proposal']);

    await click(buttonInRow('Won', 'Keep them closed'));
    expect(document.body.textContent).toContain('Only pipeline managers move deals on');
    expect(document.body.textContent).not.toContain('Anyone can reopen its won deals');

    const saved = await save(onSave);

    expect(
      saved?.stages?.map(({ name, probability, exitRule }) => ({ name, probability, exitRule })),
    ).toEqual([
      { name: 'New', probability: '10', exitRule: 'anyone' },
      { name: 'Lost', probability: 'lost', exitRule: 'anyone' },
      { name: 'Won', probability: 'won', exitRule: 'nobody' },
      { name: 'Proposal', probability: '10', exitRule: undefined },
    ]);
  });

  it('opens a stage’s rules under it: who sees it and who moves its deals', async () => {
    await render(<StagesForm onSave={vi.fn<(values: PipelineDraft) => void>()} />);

    const rules = button('Who sees New and moves its deals');

    expect(rules?.getAttribute('aria-expanded')).toBe('false');
    await click(rules);

    expect(rules?.getAttribute('aria-expanded')).toBe('true');
    expect(document.body.textContent).toContain('Seen by');
    expect(document.body.textContent).toContain('Who can move deals here');
    expect(document.body.textContent).toContain('Who can move deals on from here');
    expect(document.body.textContent).toContain('Pipeline managers always can.');
  });
});
