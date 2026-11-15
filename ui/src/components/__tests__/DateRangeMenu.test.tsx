import { Filter } from 'erxes-ui';
import { type OnUrlUpdateFunction, withNuqsTestingAdapter } from 'nuqs/adapters/testing';
import { describe, expect, it, vi } from 'vite-plus/test';
import { DateRangeMenu, DateRangeValue } from '~/components/DateRangeMenu.tsx';
import { calendarDay, click, render } from '~/test/render.ts';

/** The orders, receipts and covers filter's date menu, with its chip value. */
const dateMenu = (searchParams: string, onUrlUpdate: OnUrlUpdateFunction) => {
  const Address = withNuqsTestingAdapter({ searchParams, onUrlUpdate });

  return render(
    <Address>
      <Filter id="orders">
        <DateRangeMenu filterKey="date" />
        <output>
          <DateRangeValue filterKey="date" />
        </output>
      </Filter>
    </Address>,
  );
};

const addresses = (onUrlUpdate: ReturnType<typeof vi.fn<OnUrlUpdateFunction>>) =>
  onUrlUpdate.mock.calls.map(([update]) => update.queryString);

describe('DateRangeMenu', () => {
  it('extends the picked day into a range, kept in the address', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const container = await dateMenu('?date=2026-11-01,2026-11-01', onUrlUpdate);

    await click(calendarDay(3));
    await click(calendarDay(10));

    expect(addresses(onUrlUpdate).at(-1)).toBe('?date=2026-11-01,2026-11-10');
    expect(container.querySelector('output')?.textContent).toBe('Nov 1, 2026 – Nov 10, 2026');
  });

  it('starts from the range the address holds', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    const container = await dateMenu('?date=2026-11-03,2026-11-10', onUrlUpdate);

    expect(container.querySelector('output')?.textContent).toBe('Nov 3, 2026 – Nov 10, 2026');

    await click(calendarDay(20));

    expect(addresses(onUrlUpdate)).toEqual(['?date=2026-11-03,2026-11-20']);
  });
});
