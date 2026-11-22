import { Button, type ButtonProps } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export const SettingsButton = (props: ButtonProps) => (
  <Button
    className={cn('h-auto w-full p-2 font-semibold', props.loading && 'px-0')}
    variant="outline"
    {...props}
  />
);
