import type { ReactNode } from 'react';
import { AppearanceSettings, PrintingSettings } from './DeviceSettings';
import { GolomtConfig } from './GolomtConfig';
import { ProfileSettings } from './ProfileSettings';
import { SettingsHeader, SettingsNavigation } from './SettingsNavigation';
import { SyncSettings } from './SyncSettings';
import { type SettingsSectionKey, useSettingsSections } from './useSettingsSections';

const SECTION_CONTENT: Record<SettingsSectionKey, () => ReactNode> = {
  profile: () => <ProfileSettings />,
  appearance: () => <AppearanceSettings />,
  printing: () => <PrintingSettings />,
  terminal: () => <GolomtConfig />,
  sync: () => <SyncSettings />,
};

/**
 * The device's settings, as erxes 3.0 lays them out: the sections on the left (on top on a
 * narrow screen), the open one's cards beside them. The section open is in the URL.
 */
export const SettingsPage = () => {
  const { active } = useSettingsSections();

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col bg-background md:flex-row">
      <SettingsNavigation />
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SettingsHeader />
        <div className="min-h-0 flex-auto overflow-y-auto">
          <div className="mx-auto max-w-2xl space-y-3 px-4 py-10">
            {SECTION_CONTENT[active.value]()}
          </div>
        </div>
      </main>
    </div>
  );
};
