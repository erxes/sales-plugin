import { describe, expect, it } from 'vite-plus/test';
import { render } from '~/test/render.ts';
import {
  PAPA_CANCELLABLE,
  PAPA_RESENDABLE,
  usePapaSizeLabels,
  usePapaStatusLabels,
  usePapaStepLabels,
} from '@/papa/labels.ts';

/** The labels the hooks give, as text to read back. */
const Labels = () => (
  <pre>
    {JSON.stringify({
      statuses: usePapaStatusLabels(),
      steps: usePapaStepLabels(),
      sizes: usePapaSizeLabels(),
    })}
  </pre>
);

describe('papa labels', () => {
  it('names each Papa status, deal step and parcel size for staff', async () => {
    const page = await render(<Labels />);

    // In the hooks' own order, so the text matches key for key.
    const expected = {
      statuses: {
        DRAFT: 'Not priced',
        QUOTED: 'Priced',
        SENDING: 'Sending',
        FAILED: 'Send failed',
        NEW: 'Created',
        CONFIRM: 'Looking for a driver',
        CREATING_SHIPPING: 'Driver accepted',
        START: 'On the way',
        END: 'Delivered',
        COMPLETED: 'Delivered and paid',
        USER_CANCELLED: 'Cancelled by us',
        CANCELLED: 'Cancelled by Papa',
        EXPIRED: 'No driver took it',
      },
      steps: {
        sent: 'Sent to Papa',
        inTransit: 'In transit',
        delivered: 'Delivered',
        cancelled: 'Cancelled by us',
        failed: 'Failed',
      },
      sizes: { SMALL: 'Small', MEDIUM: 'Medium', LARGE: 'Large', BIG: 'Extra large' },
    };

    expect(page.textContent).toBe(JSON.stringify(expected));
  });

  it('cancels and prices again from the statuses the server allows', () => {
    expect(PAPA_CANCELLABLE).toEqual(['NEW', 'CONFIRM', 'CREATING_SHIPPING']);
    expect(PAPA_RESENDABLE).toEqual([
      'DRAFT',
      'QUOTED',
      'FAILED',
      'USER_CANCELLED',
      'CANCELLED',
      'EXPIRED',
    ]);
  });
});
