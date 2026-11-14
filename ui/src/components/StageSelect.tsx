import { Select } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

/** One of the pipeline's open stages. */
export const StageSelect = ({
  stages,
  value,
  onChange,
  disabled,
  flush,
}: {
  stages: { id: string; name: string; archivedAt?: Date | string | null }[];
  value: string;
  onChange: (stageId: string) => void;
  disabled?: boolean;
  /** Borderless, for a property row. */
  flush?: boolean;
}) => {
  const { t } = useTranslation('sales');

  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(stageId) => stageId && onChange(stageId)}
    >
      <Select.Trigger
        variant={flush ? 'flush' : undefined}
        aria-label={t('stage', 'Stage')}
        className="h-8"
      >
        <Select.Value />
      </Select.Trigger>
      <Select.Content>
        {stages
          .filter((stage) => !stage.archivedAt || stage.id === value)
          .map((stage) => (
            <Select.Item key={stage.id} value={stage.id}>
              {stage.name}
            </Select.Item>
          ))}
      </Select.Content>
    </Select>
  );
};
