import { NuqsAdapter } from 'nuqs/adapters/react-router/v7';
import { act, useEffect, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vite-plus/test';
import { SettingsTable } from '~/components/SettingsTable.tsx';
import { click, render } from '~/test/render.ts';

/** Makes the page render again, as a refetch or a window focus does. */
const again = new EventTarget();

/** A list page that renders again on its own, passing new handlers each time. */
const Page = () => {
  const [renders, setRenders] = useState(0);

  useEffect(() => {
    const onAgain = () => setRenders((count) => count + 1);

    again.addEventListener('render', onAgain);

    return () => again.removeEventListener('render', onAgain);
  }, []);

  return (
    <SettingsTable
      tableId="settings_test"
      rows={[{ id: 'one', title: 'Kitchen', detail: `Render ${String(renders)}` }]}
      count="1 stage"
      canChange
      nameLabel="Stage"
      detailLabel="Details"
      onOpen={() => undefined}
      onRemove={() => undefined}
      loading={false}
      error={null}
      retry={() => undefined}
      empty={null}
    />
  );
};

const menuItem = (name: string) =>
  [...document.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent === name);

describe('SettingsTable', () => {
  it('keeps a row menu open while the page renders again', async () => {
    await render(
      <MemoryRouter>
        <NuqsAdapter>
          <Page />
        </NuqsAdapter>
      </MemoryRouter>,
    );

    await click(document.querySelector('button[aria-label="Kitchen actions"]'));

    expect(menuItem('Delete')).toBeDefined();

    await act(async () => {
      again.dispatchEvent(new Event('render'));
    });

    expect(document.body.textContent).toContain('Render 1');
    expect(menuItem('Delete')).toBeDefined();
  });
});
