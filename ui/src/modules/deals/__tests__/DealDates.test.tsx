import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render } from '~/test/render.ts';
import type { Deal } from '~/lib/types.ts';
import { DealDates } from '@/deals/DealDates.tsx';

type Dated = Pick<Deal, 'startDate' | 'closeDate' | 'isComplete'>;

const renderDates = (fields: Partial<Dated>) =>
  render(<DealDates deal={{ startDate: null, closeDate: null, isComplete: false, ...fields }} />);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 16, 12, 0));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('DealDates', () => {
  it('shows nothing without dates', async () => {
    const page = await renderDates({});

    expect(page.textContent).toBe('');
  });

  it('shows the start and close dates as a range, without this year', async () => {
    const page = await renderDates({
      startDate: new Date(2026, 10, 3),
      closeDate: new Date(2026, 10, 20),
    });

    expect(page.textContent).toBe('Nov 3 – Nov 20');
    expect(page.querySelector('[title]')?.getAttribute('title')).toContain('Starts Nov 3, 2026');
  });

  it('shows the year of a date in another year', async () => {
    const page = await renderDates({ closeDate: new Date(2027, 0, 5) });

    expect(page.textContent).toBe('Jan 5, 2027');
  });

  it('marks a passed close date overdue, and a done deal not', async () => {
    const overdue = await renderDates({ closeDate: new Date(2026, 10, 10) });

    expect(overdue.querySelector('.text-destructive-text')).not.toBeNull();

    const done = await renderDates({ closeDate: new Date(2026, 10, 10), isComplete: true });

    expect(done.querySelector('.text-destructive-text')).toBeNull();
    expect(done.querySelector('.line-through')).not.toBeNull();
  });

  it('marks a close date within a day as soon', async () => {
    const page = await renderDates({ closeDate: new Date(2026, 10, 17, 9, 0) });

    expect(page.querySelector('.text-warning')).not.toBeNull();
  });
});
