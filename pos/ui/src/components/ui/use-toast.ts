import type { ReactNode } from 'react';
import { useSyncExternalStore } from 'react';
import type { ToastProps } from '@/components/ui/toast';

// One toast at a time, as the old POS client showed them.

type ToasterToast = ToastProps & { id: string; title?: ReactNode; description?: ReactNode };

/** Long enough that a closed toast finishes its exit animation first. */
const REMOVE_DELAY = 1000;

let toasts: ToasterToast[] = [];
let count = 0;
const listeners = new Set<() => void>();

const emit = (next: ToasterToast[]) => {
  toasts = next;

  for (const listener of listeners) listener();
};

const dismiss = (id: string) => {
  emit(toasts.map((item) => (item.id === id ? { ...item, open: false } : item)));
  setTimeout(() => emit(toasts.filter((item) => item.id !== id)), REMOVE_DELAY);
};

export const toast = (props: Omit<ToasterToast, 'id'>) => {
  count += 1;
  const id = String(count);

  emit([
    {
      ...props,
      id,
      open: true,
      onOpenChange: (open) => {
        if (!open) dismiss(id);
      },
    },
  ]);

  return { id, dismiss: () => dismiss(id) };
};

export const onError = (message: string) => {
  toast({ description: message, variant: 'destructive' });
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

export const useToasts = () => useSyncExternalStore(subscribe, () => toasts);
