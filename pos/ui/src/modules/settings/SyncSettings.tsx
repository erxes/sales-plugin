import { DownloadCloudIcon, ExternalLinkIcon, SendIcon } from 'lucide-react';
import { useConfig } from '@/hooks/useConfig';
import { SettingsButton, settingsButtonClass } from './components/Button';
import { SettingsRow, SettingsSection } from './components/SettingsSection';
import { FetchRemainders } from './FetchRemainders';
import { SyncConfig } from './SyncConfig';
import { DeleteOrders, SyncOrders, SyncState } from './SyncOrders';

/** What the hub pulls from erxes and sends back, and the POS's page in erxes. */
export const SyncSettings = () => {
  const { config, isAdmin } = useConfig();

  return (
    <>
      <SettingsSection
        title="erxes-ээс татах"
        description="erxes дээр өөрчилсөн мэдээллийг энэ касс руу шинэчилнэ"
        Icon={DownloadCloudIcon}
      >
        <SettingsRow
          title="ПОС тохиргоо"
          description="Кассын тохиргоо, төлбөрийн төрөл, бараа, ширээ, кассчид"
          control={
            <SyncConfig variant="outline" className={settingsButtonClass}>
              Тохиргоо татах
            </SyncConfig>
          }
        />
        {config.pos.showRemainder && (
          <SettingsRow
            title="Үлдэгдэл"
            description="Агуулахын барааны үлдэгдэл"
            control={<FetchRemainders />}
          />
        )}
      </SettingsSection>

      <SettingsSection
        title="Захиалга"
        description="Энэ кассын захиалгыг erxes руу илгээнэ"
        Icon={SendIcon}
      >
        <SettingsRow
          title="erxes руу илгээх"
          description="Илгээгдээгүй болон татгалзсан захиалгыг одоо илгээнэ"
          control={<SyncOrders />}
        >
          <SyncState />
        </SettingsRow>
        {isAdmin && (
          <SettingsRow
            title="Захиалга цэвэрлэх"
            description="Сонгосон өдрөөс өмнө төлөгдөж erxes-д очсон захиалгыг устгана. Хаалтад тоологдоогүйг үлдээнэ."
            htmlFor="delete-before"
            control={<DeleteOrders />}
          />
        )}
      </SettingsSection>

      <SettingsSection
        title="erxes дээр нээх"
        description="Энэ ПОС-ын тохиргоо шинэ цонхонд"
        Icon={ExternalLinkIcon}
      >
        <SettingsRow
          title="ПОС-ын тохиргоо"
          control={
            <SettingsButton Component="a" href={config.settingsUrl} target="_blank">
              Нээх
            </SettingsButton>
          }
        />
      </SettingsSection>
    </>
  );
};
