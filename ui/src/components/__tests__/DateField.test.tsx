import { toIsoDay } from 'erxes-ui';
import { describe, expect, it, vi } from 'vite-plus/test';
import { DateField } from '~/components/pickers.tsx';
import { calendarDay, click, render, typeInto } from '~/test/render.ts';

const field = (props: {
  value: Date | null;
  onChange: (date: Date | null) => void;
  disabled?: boolean;
}) => render(<DateField {...props} label="Close date" placeholder="None" />);

const calendar = () => document.querySelector('[role="grid"]');

/** The trigger, found by its name as a screen reader reads it. */
const trigger = (container: HTMLElement) => container.querySelector('button');

describe('DateField', () => {
  it('opens its calendar on a click and saves the picked day as that local day', async () => {
    const onChange = vi.fn<(date: Date | null) => void>();
    const container = await field({ value: new Date(2026, 10, 3), onChange });

    expect(trigger(container)?.textContent).toContain('Nov 3, 2026');
    expect(calendar()).toBeNull();

    await click(trigger(container));

    expect(calendar()).not.toBeNull();

    await click(calendarDay(14));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(toIsoDay(onChange.mock.calls[0]?.[0] ?? new Date(0))).toBe('2026-11-14');
    expect(calendar()).toBeNull();
  });

  it('shows the placeholder when empty and saves a typed day', async () => {
    const onChange = vi.fn<(date: Date | null) => void>();
    const container = await field({ value: null, onChange });

    expect(trigger(container)?.textContent).toContain('None');

    await click(trigger(container));

    await typeInto(document.querySelector('[role="dialog"] input'), '2026-12-25');

    expect(onChange.mock.calls.map(([date]) => date && toIsoDay(date))).toEqual(['2026-12-25']);
  });

  it('clears the date', async () => {
    const onChange = vi.fn<(date: Date | null) => void>();
    const container = await field({ value: new Date(2026, 10, 3), onChange });

    await click(trigger(container));
    await click(document.querySelector('[role="dialog"] button[aria-label="Clear"]'));

    expect(onChange).toHaveBeenCalledWith(null);
    expect(calendar()).toBeNull();
  });

  it('saves nothing when the same day is picked again', async () => {
    const onChange = vi.fn<(date: Date | null) => void>();
    const container = await field({ value: new Date(2026, 10, 3, 15, 30), onChange });

    await click(trigger(container));
    await click(calendarDay(3));

    expect(onChange).not.toHaveBeenCalled();
  });

  it('stays closed when disabled', async () => {
    const container = await field({
      value: null,
      onChange: vi.fn<(date: Date | null) => void>(),
      disabled: true,
    });

    await click(trigger(container));

    expect(calendar()).toBeNull();
  });
});
