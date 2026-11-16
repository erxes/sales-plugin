import { Select } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { StageDot } from './StageDot.tsx';

/** One of the pipeline's open stages. */
export const StageSelect = ({
  stages,
  value,
  onChange,
  disabled,
}: {
  stages: { id: string; name: string; color: string; archivedAt?: Date | string | null }[];
  value: string;
  onChange: (stageId: string) => void;
  disabled?: boolean;
}) => {
  const { t } = useTranslation('sales');

  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(stageId) => stageId && onChange(stageId)}
    >
      <Select.Trigger aria-label={t('stage', 'Stage')}>
        <Select.Value />
      </Select.Trigger>
      <Select.Content>
        {stages
          .filter((stage) => !stage.archivedAt || stage.id === value)
          .map((stage) => (
            <Select.Item key={stage.id} value={stage.id}>
              <span className="flex items-center gap-2">
                <StageDot color={stage.color} />
                {stage.name}
              </span>
            </Select.Item>
          ))}
      </Select.Content>
    </Select>
  );
};
