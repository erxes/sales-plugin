import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { usePanelExpansion } from './PanelExpansion';

export type RecordSidePanelTab = {
  value: string;
  label: string;
  icon: LucideIcon;
  count?: number;
  content: ReactNode;
};

export type RecordSidePanelTabsProps = {
  tabs: RecordSidePanelTab[];
  value: string;
  onValueChange: (value: string) => void;
  /** The tab that, once the panel expands, stays open on the left beside the others. */
  overviewTab?: string;
  overviewHeader?: ReactNode;
  /** The tab picked on the right when the overview was picked before expanding. */
  expandedDefaultTab?: string;
};

/** How the tabs lay out: in a row, down the side when expanded, or beside the overview. */
const layoutFor = (expanded: boolean, splitOverview: boolean) => {
  if (splitOverview)
    return {
      content:
        'grid grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto_minmax(0,1fr)] md:grid-cols-[360px_minmax(0,1fr)] md:grid-rows-[auto_minmax(0,1fr)]',
      navigation:
        'col-start-1 row-start-2 box-content h-9 items-center gap-1 border-b bg-background px-3 md:col-start-2 md:row-start-1',
    };

  if (expanded)
    return {
      content: 'flex flex-row',
      navigation: 'w-14 flex-col overflow-y-auto border-r bg-sidebar p-2 sm:w-48 sm:p-3',
    };

  return {
    content: 'flex flex-col',
    navigation: 'box-content h-9 items-center gap-1 border-b bg-background px-2',
  };
};

const TabTrigger = ({ tab, vertical }: { tab: RecordSidePanelTab; vertical: boolean }) => (
  <TabsTrigger
    value={tab.value}
    title={vertical ? tab.label : undefined}
    className={cn(
      'relative text-xs font-medium text-zinc-500 shadow-none hover:bg-accent data-[state=active]:bg-transparent data-[state=active]:text-primary data-[state=active]:shadow-none motion-reduce:transition-none',
      vertical
        ? 'h-9 justify-start gap-2.5 rounded-md px-2.5 data-[state=active]:bg-primary/10 data-[state=active]:hover:bg-primary/10'
        : 'h-full gap-1.5 rounded-none px-3 after:absolute after:inset-x-0 after:bottom-0 after:-mb-px after:h-0.5 data-[state=active]:after:bg-primary',
    )}
  >
    <tab.icon className="size-4 shrink-0" aria-hidden="true" />
    <span className={vertical ? 'sr-only sm:not-sr-only' : undefined}>{tab.label}</span>
    {tab.count !== undefined && (
      <span className={cn('tabular-nums text-zinc-400', vertical && 'sr-only sm:not-sr-only')}>
        {tab.count}
      </span>
    )}
  </TabsTrigger>
);

/** The record's tabs; expanded, the overview tab stays open beside the one picked. */
export const RecordSidePanelTabs = ({
  tabs,
  value,
  onValueChange,
  overviewTab,
  overviewHeader,
  expandedDefaultTab,
}: RecordSidePanelTabsProps) => {
  const { expanded } = usePanelExpansion();
  const splitOverview = expanded && Boolean(overviewTab);
  const navigationTabs = splitOverview ? tabs.filter((tab) => tab.value !== overviewTab) : tabs;

  const selected =
    splitOverview && value === overviewTab
      ? (expandedDefaultTab ?? navigationTabs[0]?.value ?? value)
      : value;

  const layout = layoutFor(expanded, splitOverview);
  const vertical = expanded && !splitOverview;

  return (
    <Tabs
      value={selected}
      onValueChange={onValueChange}
      orientation={vertical ? 'vertical' : 'horizontal'}
      className={cn('min-h-0 min-w-0 flex-1', layout.content)}
    >
      <div className={cn('flex min-w-0 flex-none overflow-hidden', layout.navigation)}>
        <TabsList
          aria-label="Бичлэгийн цэс"
          className={cn(
            'flex h-auto min-w-0 items-stretch gap-1 rounded-none bg-transparent p-0 text-zinc-400',
            vertical ? 'flex-col' : 'h-full',
          )}
        >
          {navigationTabs.map((tab) => (
            <TabTrigger key={tab.value} tab={tab} vertical={vertical} />
          ))}
        </TabsList>
      </div>
      {tabs.map((tab) => {
        const isOverview = splitOverview && tab.value === overviewTab;

        return (
          <TabsContent
            key={tab.value}
            value={tab.value}
            forceMount={isOverview || undefined}
            className={cn(
              'mt-0 min-h-0 min-w-0 flex-1 flex-col focus-visible:ring-0 focus-visible:ring-offset-0',
              isOverview
                ? 'relative col-start-1 row-start-1 flex border-b bg-background md:row-span-2 md:border-b-0 md:border-r'
                : 'data-[state=active]:flex data-[state=inactive]:hidden data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:duration-150 motion-reduce:animate-none',
              splitOverview &&
                !isOverview &&
                'col-start-1 row-start-3 md:col-start-2 md:row-start-2',
            )}
          >
            {isOverview && overviewHeader && (
              <div className="box-content flex h-9 min-w-0 flex-none items-center gap-2 border-b px-3">
                {overviewHeader}
              </div>
            )}
            {tab.content}
          </TabsContent>
        );
      })}
    </Tabs>
  );
};
