import { expectAccessible, unique } from './fixtures.ts';
import { expect, test } from './integrations.ts';

// Core's automation builder with a sales trigger: the deal's fields and stages in its conditions.

test("an automation on a deal's move is conditioned on its stage", async ({
  page,
  api,
  sales,
  errors,
}) => {
  const pipelineName = `Pipe ${unique()}`;
  const board = await sales.boards.create({ name: `Board ${unique()}` });

  const pipeline = await sales.pipelines.create({
    boardId: board.id,
    name: pipelineName,
    stages: [{ name: 'New' }, { name: 'Won' }],
  });

  const won = (await sales.pipelines.get({ id: pipeline.id })).stages.find(
    (stage) => stage.name === 'Won',
  );

  const name = `Deals won ${unique()}`;

  await page.goto('/automations');
  await page.getByRole('button', { name: 'New automation' }).click();
  await page.waitForURL(/\/automations\/\w+$/);

  const automationId = new URL(page.url()).pathname.split('/').at(-1) ?? '';

  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('button', { name: /^Trigger / }).click();

  const inspector = page.getByRole('complementary').last();

  await inspector.getByRole('button', { name: /Customer created/ }).click();
  await page.keyboard.type('Deal moved');
  await page.getByRole('option', { name: 'Deal moved to another stage' }).click();
  await expect(
    inspector.getByRole('button', { name: 'Sales Deal moved to another stage' }),
  ).toBeVisible();

  // The rule's fields: sales' customer totals, and what the move carries.
  await inspector.getByRole('button', { name: 'Add filter rule' }).click();

  const fields = page.getByRole('listbox', { name: 'Suggestions' });

  await expect(fields.getByRole('option', { name: /^Sales/ })).toBeVisible();

  const moved = fields.getByRole('group', { name: 'Deal moved to another stage' });

  for (const field of ['Deal name', 'Stage', 'Pipeline', 'Previous stage', 'Amount']) {
    await expect(moved.getByRole('option', { name: field, exact: true })).toBeVisible();
  }

  await moved.getByRole('option', { name: 'Stage', exact: true }).click();

  // The value is picked from the stages by name, not typed as an id.
  const stages = page.getByRole('listbox', { name: 'Suggestions' });

  await expect(stages.getByRole('option', { name: `${pipelineName} · Won` })).toBeVisible();

  // Each choice names one stage: two "Retail · New" can't be told apart.
  const labels = await stages.getByRole('option').allTextContents();

  expect(
    labels.filter((label, index) => labels.indexOf(label) !== index),
    'stage choices that read the same',
  ).toEqual([]);
  await stages.getByRole('option', { name: `${pipelineName} · Won` }).click();
  await page.keyboard.press('Escape');
  await expect(inspector.getByRole('button', { name: /^Value:/ })).toContainText(
    `${pipelineName} · Won`,
  );
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();

  // Save turns disabled while it is sent, so the stored trigger is read once it lands.
  await expect
    .poll(async () => (await api.automations.get({ id: automationId })).definition.trigger)
    .toMatchObject({
      kind: 'event',
      event: 'sales.deal.moved',
      conditions: { rules: [{ path: 'event.payload.stageId', value: [won?.id] }] },
    });

  // Opened again, the condition reads the stage's name.
  await page.reload();
  await page.getByRole('button', { name: /^Trigger / }).click();
  await expect(inspector.getByRole('button', { name: /^Value:/ })).toContainText(
    `${pipelineName} · Won`,
  );
  await expect(inspector.getByRole('button', { name: 'Field: Stage' })).toBeVisible();

  // The list of fields a rule picks from is a named dialog.
  await inspector.getByRole('button', { name: 'Add filter rule' }).click();
  await expect(page.getByRole('listbox', { name: 'Suggestions' })).toBeVisible();
  await expectAccessible(page);

  // The builder asks for its automation's runs while open, so it closes before the delete.
  await page.goto('about:blank');
  await api.automations.remove({ id: automationId });
  expect(errors).toEqual([]);
});
