import React from 'react';
import { Badge } from '@mantine/core';
import { EyeOff } from 'lucide-react';

export const HiddenSourceBadge: React.FC<{ t: (key: string) => string }> = ({ t }) => (
  <Badge variant="default" size="sm" leftSection={<EyeOff size={11} aria-hidden />} style={{ flexShrink: 0 }}>
    {t('settings.modelSources.hidden')}
  </Badge>
);

export function sourceNameColor(hidden: boolean): string {
  return hidden ? 'var(--text-muted)' : 'var(--mantine-color-default-color)';
}
