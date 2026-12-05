import React from 'react';
import { ActionIcon, Group, Text, Tooltip } from '@mantine/core';
import { FileText, Pencil, type LucideIcon } from 'lucide-react';
import type { AiNameSource } from '../../../../shared/aiName';
import { RenameInput } from '../RenameInput';

export interface HeaderTitleEditProps {
  title: string;
  titleEditing: boolean;
  titleEditValue: string;
  setTitleEditValue: (value: string) => void;
  onCommitTitleEdit: () => void;
  onCancelTitleEdit: () => void;
  onStartTitleEdit: () => void;
  titleInputRef: React.RefObject<HTMLInputElement | null>;
  aiSource: AiNameSource | null;
}

export const HeaderTitleField: React.FC<HeaderTitleEditProps & {
  t: (key: string) => string;
  icon?: LucideIcon | React.ComponentType<{ size?: number }>;
  extra?: React.ReactNode;
}> = ({
  title, titleEditing, titleEditValue, setTitleEditValue, onCommitTitleEdit, onCancelTitleEdit, onStartTitleEdit,
  titleInputRef, aiSource, t, icon: Icon = FileText, extra,
}) => (titleEditing ? (
  <RenameInput
    ref={titleInputRef}
    value={titleEditValue}
    onChange={setTitleEditValue}
    ai={aiSource}
    commitOnBlur
    onCommit={onCommitTitleEdit}
    onCancel={onCancelTitleEdit}
    aria-label={t('context.editH1')}
    variant="default"
    size="xs"
    fw={600}
    style={{ flex: 1, minWidth: 0 }}
  />
) : (
  <Group gap={8} flex={1} wrap="nowrap" style={{ minWidth: 0 }}>
    <Group gap={6} wrap="nowrap" style={{ minWidth: 0, overflow: 'hidden' }}>
      <Icon size={13} />
      <Text
        fz="var(--font-size-base)"
        c="var(--mantine-color-text)"
        fw={600}
        style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, cursor: 'default' }}
      >{title}</Text>
    </Group>
    {}
    <Tooltip label={t('context.editH1')} position="bottom">
      <ActionIcon
        onClick={onStartTitleEdit}
        aria-label={t('context.editH1')}
        variant="subtle"
        size="sm"
        c="dimmed"
      >
        <Pencil size={13} />
      </ActionIcon>
    </Tooltip>
    {extra}
  </Group>
));
