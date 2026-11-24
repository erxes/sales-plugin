import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createInstance } from 'i18next';
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach } from 'vite-plus/test';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const matchMedia = window.matchMedia.bind(window);

/**
 * A browser set to reduce motion, so auto-animate (erxes-ui's filter bar) does
 * not animate: happy-dom rejects a canceled animation's promise and nothing catches it.
 */
window.matchMedia = (query) =>
  matchMedia(query === '(prefers-reduced-motion: reduce)' ? 'all' : query);

const i18n = createInstance();

await i18n.use(initReactI18next).init({ lng: 'en', resources: {} });

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = '';
});

/** Renders into the page, as web would: with a query client and English. */
export const render = async (node: ReactNode) => {
  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  await act(async () => {
    root?.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(QueryClientProvider, { client }, node),
      ),
    );
  });

  return container;
};

/** Clicks like a pointer does: down, up, then click. */
export const click = async (element: Element | null | undefined) => {
  if (!element) throw new Error('Nothing to click');

  await act(async () => {
    element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    element.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
    element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
  });
  // Base UI opens and closes popups a frame later.
  await act(async () => new Promise((done) => setTimeout(done, 20)));
};

/** The tab whose name starts with `name`; a mark ("Not saved") comes after the name. */
export const tab = (name: string) =>
  [...document.querySelectorAll('[role="tab"]')].find((each) => each.textContent?.startsWith(name));

/**
 * The date field labelled `label`: erxes-ui names its button by the field's label
 * (`aria-labelledby`). Found afresh each time, as the trigger is a new button once pressed.
 */
export const dateField = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button[aria-labelledby]')].find((button) => {
    const [labelId] = button.getAttribute('aria-labelledby')?.split(' ') ?? [];

    return document.getElementById(labelId ?? '')?.textContent === label;
  });

/** The day button for `day` of the open calendar's month. */
export const calendarDay = (day: number) =>
  [...document.querySelectorAll<HTMLButtonElement>('[role="grid"] button')].find(
    (button) => button.textContent === String(day),
  );

/** Types into a text box the way React hears it: the native setter, then an input event. */
export const typeInto = async (input: HTMLInputElement | null, text: string) => {
  if (!input) throw new Error('Nothing to type into');

  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');

  await act(async () => {
    input.focus();
    descriptor?.set?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
