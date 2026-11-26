import { Loader2Icon, type LucideProps } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export const LoaderIcon = ({ className, ...rest }: LucideProps) => (
  <Loader2Icon className={cn('animate-spin h-5 w-5 mr-2 text-primary', className)} {...rest} />
);

const LoaderWrapper = ({
  className,
  children,
  style,
}: {
  className?: string;
  children: ReactNode;
  style?: CSSProperties;
}) => (
  <div
    style={style}
    className={cn(
      'flex items-center justify-center flex-auto font-medium text-muted-foreground',
      className,
    )}
  >
    {children}
  </div>
);

const LoaderText = () => <span>Уншиж байна...</span>;

export const Loader = ({ className, style }: { className?: string; style?: CSSProperties }) => (
  <LoaderWrapper className={className} style={style}>
    <LoaderIcon />
    <LoaderText />
  </LoaderWrapper>
);
