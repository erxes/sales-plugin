import { type ReactNode, useEffect, useEffectEvent, useRef } from 'react';
import { createPortal } from 'react-dom';

/**
 * Prints `children` without leaving the page: they show only in print (`print-portal`), the print
 * dialog opens once they are here, and `onDone` runs when it closes.
 */
export const PrintPortal = ({ children, onDone }: { children: ReactNode; onDone: () => void }) => {
  const done = useEffectEvent(onDone);
  const printed = useRef(false);

  useEffect(() => {
    if (printed.current) return;

    printed.current = true;

    // print() returns once its dialog closes.
    window.print();
    done();
  }, []);

  return createPortal(<div className="print-portal">{children}</div>, document.body);
};
