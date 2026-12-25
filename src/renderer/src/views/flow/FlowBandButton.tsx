import React from 'react';
import { ActionIcon, Button, Tooltip } from '@mantine/core';

interface FlowBandButtonProps {
  compact: boolean;
  label: string;
  icon: React.ReactNode;
  tone?: 'default' | 'primary' | 'danger';
  onClick: () => void;
  disabled?: boolean;
}

export const FlowBandButton: React.FC<FlowBandButtonProps> = ({ compact, label, icon, tone = 'default', onClick, disabled }) => {
  const shared = { onClick, disabled, style: { flexShrink: 0 } };
  if (compact) {
    const iconOnly = { ...shared, size: 30, 'aria-label': label };
    return (
      <Tooltip label={label} position="bottom">
        {tone === 'default' ? <ActionIcon variant="default" {...iconOnly}>{icon}</ActionIcon>
          : tone === 'danger' ? <ActionIcon variant="filled" color="red" {...iconOnly}>{icon}</ActionIcon>
            : <ActionIcon variant="filled" {...iconOnly}>{icon}</ActionIcon>}
      </Tooltip>
    );
  }
  const labelled = { ...shared, size: 'xs', leftSection: icon };
  if (tone === 'danger') return <Button variant="filled" color="red" {...labelled}>{label}</Button>;
  if (tone === 'primary') return <Button variant="filled" {...labelled}>{label}</Button>;
  return <Button variant="default" {...labelled}>{label}</Button>;
};
