import { act } from 'react';
import { vi } from 'vite-plus/test';

/** How tall each sortable row is laid out. */
const ROW_HEIGHT = 40;

/**
 * Lays the page's sortable rows out one under another for dnd-kit to measure. The test page has
 * no layout, so every box sits at 0 and no row would be above another.
 */
export const layOutRows = () => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const index = [...document.querySelectorAll('.sortable')].indexOf(this);

    // Anything else keeps the test page's empty box.
    return DOMRect.fromRect(
      index === -1 ? {} : { x: 0, y: index * ROW_HEIGHT, width: 600, height: ROW_HEIGHT },
    );
  });
};

/** One key press, then the time dnd-kit takes to measure and move. */
const press = (target: EventTarget, code: string) =>
  act(async () => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        code,
        key: code === 'Space' ? ' ' : code,
        bubbles: true,
        cancelable: true,
      }),
    );
    await new Promise((done) => setTimeout(done, 30));
  });

/**
 * Moves a row by its drag handle as a keyboard does: Space picks it up, the arrows move it
 * `steps` rows (up when negative), Space drops it. Call `layOutRows` first.
 */
export const moveByKeys = async (handle: Element | null | undefined, steps: number) => {
  if (!(handle instanceof HTMLElement)) throw new Error('No handle to move by');

  handle.focus();
  await press(handle, 'Space');

  for (let step = 0; step < Math.abs(steps); step += 1) {
    await press(document, steps < 0 ? 'ArrowUp' : 'ArrowDown');
  }

  await press(document, 'Space');
};
