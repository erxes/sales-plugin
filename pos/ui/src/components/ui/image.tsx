import { Package } from 'lucide-react';
import { type ImgHTMLAttributes, useState } from 'react';
import { cn } from '@/lib/utils';

const PLACEHOLDER = '/product.png';

/**
 * An image, or the package icon when it has none or fails to load. `fill` (the default with no
 * width or height) covers its positioned parent.
 */
export const Image = ({
  src,
  alt = '',
  fallBack,
  width,
  height,
  className,
  ...rest
}: ImgHTMLAttributes<HTMLImageElement> & { src?: string | null; fallBack?: string }) => {
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const fill = !width && !height;
  const shown = failed ? (fallBack ?? PLACEHOLDER) : src || fallBack || PLACEHOLDER;

  if (shown === PLACEHOLDER)
    return (
      <Package
        className={cn(
          'text-zinc-300',
          fill && 'h-12 w-12 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 absolute',
          className,
        )}
        strokeWidth={0.5}
      />
    );

  return (
    <img
      {...rest}
      src={shown}
      alt={alt}
      width={width}
      height={height}
      onError={() => setFailed(true)}
      onLoad={() => setLoading(false)}
      className={cn(
        fill && 'absolute inset-0 h-full w-full',
        className,
        loading && 'blur-2xl',
        'text-black',
      )}
    />
  );
};
