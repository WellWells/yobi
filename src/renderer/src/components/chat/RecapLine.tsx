import { ActionIcon, Box, Group, Stack, Text, Tooltip } from '@mantine/core';
import { NotebookText, X } from 'lucide-react';
import { GroupHeader } from '../GroupHeader';

interface RecapBodyProps {
  title: string;
  lines: readonly string[];
  emptyText: string;
  timeLabel: string;
}

export function RecapBody({ title, lines, emptyText, timeLabel }: RecapBodyProps) {
  return (
    <Stack gap={4} style={{ minWidth: 0 }}>
      <Group gap={8} wrap="nowrap">
        <GroupHeader variant="plain" icon={<NotebookText size={14} />} label={title} />
        {timeLabel && (
          <Text fz="var(--font-size-sm)" c="var(--text-muted)" style={{ fontVariantNumeric: 'tabular-nums' }}>
            {timeLabel}
          </Text>
        )}
      </Group>
      {lines.length > 0
        ? lines.map((line, index) => <Text key={index} size="sm">{line}</Text>)
        : <Text size="sm" c="var(--text-muted)">{emptyText}</Text>}
    </Stack>
  );
}

interface RecapLineProps extends RecapBodyProps {
  dismissLabel: string;
  onDismiss: () => void;
}

export function RecapLine({ dismissLabel, onDismiss, ...body }: RecapLineProps) {
  return (
    <Box style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 10, padding: '8px 10px' }}>
      <Group justify="space-between" align="flex-start" wrap="nowrap" gap={8}>
        <RecapBody {...body} />
        <Tooltip label={dismissLabel}>
          <ActionIcon variant="subtle" color="gray" size="sm" aria-label={dismissLabel} onClick={onDismiss} style={{ flexShrink: 0 }}>
            <X size={14} />
          </ActionIcon>
        </Tooltip>
      </Group>
    </Box>
  );
}
