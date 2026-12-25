import React from 'react';
import { ActionIcon, Box, Group, Text, Tooltip } from '@mantine/core';
import { Check, Copy } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { AppButton } from '../../../../components/AppButton';
import { CopyIconButton } from '../../../../components/CopyIconButton';
import { useCopyFeedback } from '../../../../hooks/useCopyFeedback';

type T = (key: string) => string;

export const CardHeader: React.FC<{ icon: LucideIcon; title: string; right?: React.ReactNode }> = ({ icon: Icon, title, right }) => (
  <Group justify="space-between" align="center">
    <Group gap={8} align="center" wrap="nowrap">
      <Icon size={18} color="var(--mantine-color-accent)" style={{ flexShrink: 0 }} />
      <Text fz="var(--font-size-xl)" fw={700} c="var(--mantine-color-default-color)">{title}</Text>
    </Group>
    {right}
  </Group>
);

export const Plain: React.FC<{ children: React.ReactNode; strong?: boolean }> = ({ children, strong }) => (
  <Text fz="var(--font-size-sm)" c={strong ? 'var(--mantine-color-default-color)' : 'dimmed'} lh={1.6}>{children}</Text>
);

export const CopyLine: React.FC<{ value: string; label?: string; t: T }> = ({ value, label, t }) => (
  <Box>
    {label && <Plain>{label}</Plain>}
    <Group gap={4} wrap="nowrap" align="flex-start">
      <Text fz="var(--font-size-sm)" ff="var(--font-mono)" c="var(--mantine-color-default-color)" lh={1.6} pt={3} style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{value}</Text>
      <CopyIconButton value={value} copyLabel={t('common.copy')} copiedLabel={t('common.copied')} />
    </Group>
  </Box>
);

export const CopyButton: React.FC<{ text: string; label: string; primary?: boolean }> = ({ text, label, primary = false }) => {
  const { copied, copy } = useCopyFeedback();
  return (
    <AppButton variant={primary ? 'filled' : 'default'} leftSection={copied ? <Check size={14} /> : <Copy size={14} />} onClick={() => { void copy(text); }}>
      {label}
    </AppButton>
  );
};

export const RowButton: React.FC<{ icon: React.ReactNode; label: string; name: string; onClick: () => void }> = ({ icon, label, name, onClick }) => (
  <Tooltip label={label}>
    <ActionIcon variant="subtle" size={26} onClick={onClick} aria-label={name}>{icon}</ActionIcon>
  </Tooltip>
);

export const InnerBox: React.FC<{ children: React.ReactNode; p?: string }> = ({ children, p = '12px' }) => (
  <Box
    p={p}
    bg="var(--mantine-color-bg-tertiary)"
    style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: 'var(--radius-sm)' }}
  >
    {children}
  </Box>
);
