import {
  CircleDotIcon,
  ClockIcon,
  HashIcon,
  HistoryIcon,
  InfoIcon,
  LayersIcon,
  PackageIcon,
  ReceiptTextIcon,
  UserIcon,
} from 'lucide-react';
import { format } from 'date-fns';
import { useState } from 'react';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { PanelField } from '@/modules/record-side-panel/PanelField';
import { PanelSection } from '@/modules/record-side-panel/PanelSection';
import { usePanelWidth } from '@/modules/record-side-panel/panelWidth';
import { RecordSidePanel } from '@/modules/record-side-panel/RecordSidePanel';
import type { RecordSidePanelTab } from '@/modules/record-side-panel/RecordSidePanelTabs';
import { ActionBadge, SourceBadge } from './LogBadge';
import { FieldChanges, ItemChanges } from './LogChangeViews';
import { itemChanges, logReference, logTarget, type OrderLog } from './orderLogUtils';
import { useUserLabel } from './useUserLabel';

/** Who made the change, when, and to what; then the fields that changed. */
const LogDetail = ({ log }: { log: OrderLog }) => {
  const userLabel = useUserLabel();

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="border-b px-3 pb-2">
        <PanelSection title="Ерөнхий" nested>
          <PanelField icon={HashIcon} label="Объект">
            <span className="tabular-nums">{logTarget(log)}</span>
          </PanelField>
          <PanelField icon={ReceiptTextIcon} label="Дугаар">
            <span className="break-all tabular-nums">{logReference(log)}</span>
          </PanelField>
          <PanelField icon={LayersIcon} label="Эх үүсвэр">
            <SourceBadge log={log} />
          </PanelField>
          <PanelField icon={CircleDotIcon} label="Үйлдэл">
            <ActionBadge log={log} />
          </PanelField>
          <PanelField icon={UserIcon} label="Хэрэглэгч">
            {userLabel(log.userId)}
          </PanelField>
          <PanelField icon={ClockIcon} label="Хэзээ">
            <span className="tabular-nums">{format(log.occurredAt, 'yyyy.MM.dd HH:mm:ss')}</span>
          </PanelField>
        </PanelSection>
      </div>
      <div className="px-3 pb-2">
        <FieldChanges log={log} />
      </div>
    </div>
  );
};

/** A log's changes beside the list: its detail, and the cart's lines when they changed. */
export const OrderLogPanel = ({ log, onClose }: { log: OrderLog; onClose: () => void }) => {
  const [tab, setTab] = useState('detail');
  const isMobile = useMediaQuery('(max-width: 767px)');
  const [panelWidth, setPanelWidth] = usePanelWidth('pos_order_log_panel_width');
  const items = itemChanges(log);

  const tabs: RecordSidePanelTab[] = [
    { value: 'detail', label: 'Дэлгэрэнгүй', icon: InfoIcon, content: <LogDetail log={log} /> },
    ...(items
      ? [
          {
            value: 'items',
            label: 'Бараа',
            icon: PackageIcon,
            count: items.after.length,
            content: <ItemChanges items={items} />,
          },
        ]
      : []),
  ];

  return (
    <RecordSidePanel
      width={panelWidth}
      onWidthChange={isMobile ? undefined : setPanelWidth}
      expanded={isMobile || undefined}
      expandable={false}
    >
      <RecordSidePanel.Layout
        header={
          <RecordSidePanel.Header
            avatar={
              <span className="flex size-7 flex-none items-center justify-center rounded-full bg-muted text-muted-foreground">
                <HistoryIcon className="size-4" aria-hidden="true" />
              </span>
            }
            title={<span className="tabular-nums">{logTarget(log)}</span>}
            actions={<ActionBadge log={log} />}
            onClose={onClose}
          />
        }
        tabs={tabs}
        value={tab}
        onValueChange={setTab}
      />
    </RecordSidePanel>
  );
};
