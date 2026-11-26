import { CircleAlertIcon, CircleCheckIcon, CircleXIcon, InfoIcon, X } from 'lucide-react';
import { Toast as ToastPrimitives } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export const ToastProvider = ToastPrimitives.Provider;

export const ToastViewport = ({
  className,
  ...props
}: ComponentProps<typeof ToastPrimitives.Viewport>) => (
  <ToastPrimitives.Viewport
    className={cn(
      'pointer-events-none fixed top-0 z-100 flex max-h-screen w-full flex-col-reverse p-4 sm:bottom-0 sm:right-0 sm:top-auto sm:flex-col md:max-w-[420px]',
      className,
    )}
    {...props}
  />
);

const toastClass =
  'group pointer-events-auto relative flex w-full items-center gap-2 overflow-hidden rounded-md border bg-background p-4 pr-7 text-foreground shadow-lg transition-all data-[swipe=cancel]:translate-x-0 data-[swipe=end]:translate-x-(--radix-toast-swipe-end-x) data-[swipe=move]:translate-x-(--radix-toast-swipe-move-x) data-[swipe=move]:transition-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[swipe=end]:animate-out data-[state=closed]:fade-out-80 data-[state=closed]:slide-out-to-right-full data-[state=open]:slide-in-from-top-full sm:data-[state=open]:slide-in-from-bottom-full';

type ToastVariant = 'default' | 'success' | 'warning' | 'destructive';

/** erxes 3.0's toasts: white, with the variant as a coloured icon. */
const TOAST_ICONS: Record<ToastVariant, ReactNode> = {
  success: <CircleCheckIcon className="fill-success text-background" />,
  warning: <CircleAlertIcon className="fill-warning text-background" />,
  destructive: <CircleXIcon className="fill-destructive text-background" />,
  default: <InfoIcon className="fill-info text-background" />,
};

export type ToastProps = ComponentProps<typeof ToastPrimitives.Root> & {
  variant?: ToastVariant | null;
};

export const Toast = ({ className, variant, children, ...props }: ToastProps) => (
  <ToastPrimitives.Root className={cn(toastClass, className)} {...props}>
    <div className="mb-auto mt-0.5 flex-none [&>svg]:size-4.5">
      {TOAST_ICONS[variant ?? 'default']}
    </div>
    {children}
  </ToastPrimitives.Root>
);

export const ToastClose = ({
  className,
  ...props
}: ComponentProps<typeof ToastPrimitives.Close>) => (
  <ToastPrimitives.Close
    className={cn(
      'absolute right-1 top-1 rounded-md p-1 text-foreground/50 opacity-0 transition-opacity hover:text-foreground focus:opacity-100 focus:outline-hidden focus:ring-1 group-hover:opacity-100',
      className,
    )}
    aria-label="Хаах"
    toast-close=""
    {...props}
  >
    <X className="size-4" />
  </ToastPrimitives.Close>
);

export const ToastTitle = ({
  className,
  ...props
}: ComponentProps<typeof ToastPrimitives.Title>) => (
  <ToastPrimitives.Title
    className={cn('text-sm font-semibold [&+div]:text-xs', className)}
    {...props}
  />
);

export const ToastDescription = ({
  className,
  ...props
}: ComponentProps<typeof ToastPrimitives.Description>) => (
  <ToastPrimitives.Description className={cn('text-[13px] opacity-90', className)} {...props} />
);
