/** An option row in a filter's command list. */
export const filterItemClass =
  'h-8 gap-2 rounded-sm px-2 text-[13px] text-foreground data-[selected=true]:text-foreground [&>svg]:size-4 [&>svg]:shrink-0';

export const filterInputClass =
  'flex h-8 w-full rounded-md bg-background px-3 text-[13px] font-medium outline-hidden placeholder:text-zinc-400 disabled:cursor-not-allowed disabled:opacity-50';

export const filterDialogClass = 'border shadow-lg sm:rounded-lg';

export const filterDialogOverlayClass = 'bg-black/80';

export const filterDialogButtonClass = 'h-8 rounded px-3 text-[13px] font-semibold';

/** How a picked option reads in a list. */
export const filterActiveClass = 'text-primary data-[selected=true]:text-primary';
