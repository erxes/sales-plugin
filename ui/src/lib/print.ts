const sameOrigin = (sheet: CSSStyleSheet) =>
  !sheet.href || new URL(sheet.href).origin === window.location.origin;

/** The page's own CSS (another origin's can't be read), so a printout looks as on screen. */
const pageCss = () =>
  [...document.styleSheets, ...document.adoptedStyleSheets]
    .filter(sameOrigin)
    .flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText))
    .join('\n');

/** Prints the element alone, from a hidden frame with the page's styles. */
export const printElement = (element: HTMLElement) => {
  const frame = document.createElement('iframe');

  frame.setAttribute('aria-hidden', 'true');
  frame.className = 'fixed size-0 border-0';
  document.body.append(frame);

  const page = frame.contentDocument;
  const view = frame.contentWindow;

  if (!page || !view) {
    frame.remove();

    return;
  }

  const style = page.createElement('style');

  style.textContent = pageCss();
  page.head.append(style);
  page.body.append(page.importNode(element, true));
  view.addEventListener('afterprint', () => frame.remove());
  view.print();
};
