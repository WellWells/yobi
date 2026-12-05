import React from 'react';
import { RotateCcw } from 'lucide-react';
import { AppButton } from '../../../components/AppButton';
import { SettingRow } from '../../../components/SettingRow';

interface Props {
  label: string;
  status: string;
  resetLabel: string;
  hasCheckpoint: boolean;
  onReset: () => void;
}

export const CheckpointRow: React.FC<Props> = ({ label, status, resetLabel, hasCheckpoint, onReset }) => (
  <SettingRow
    label={label}
    hint={status}
    control={(
      <AppButton
        variant="default"
        size="xs"
        leftSection={<RotateCcw size={14} />}
        onClick={onReset}
        disabled={!hasCheckpoint}
      >
        {resetLabel}
      </AppButton>
    )}
  />
);
