import { Button, type ButtonProps } from '@/components/ui/button';

/** The look of a settings row's action: small, of the rows' control width. */
export const settingsButtonClass = 'h-8 w-32 rounded px-2 text-[13px] font-medium';

/** A settings row's action, outlined. */
export const SettingsButton = (props: ButtonProps) => (
  <Button variant="outline" {...props} className={settingsButtonClass} />
);
