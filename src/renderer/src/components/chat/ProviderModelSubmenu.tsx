import React from 'react';
import { Group, Text, VisuallyHidden } from '@mantine/core';
import { Menu } from '../AppMenu';
import { Check, ChevronRight } from 'lucide-react';
import type { PickerModel } from '../../config/models';
import { useHandheld } from '../../hooks/useHandheld';
import { useI18nStore } from '../../store/i18nStore';

export interface SubmenuModelEntry {
  id: string;
  label: string;
}

export interface ProviderSubmenuRowProps {
  model: PickerModel;
  isSelected: boolean;
  badges: React.ReactNode;
  itemStyle: React.CSSProperties;
  itemRef?: (node: HTMLButtonElement | null) => void;
  onChange: (url: string) => void;
}

interface ProviderModelSubmenuProps extends ProviderSubmenuRowProps {
  entries: readonly SubmenuModelEntry[];
  selectedModelId: string;
  summary: React.ReactNode;
  onPickModel: (id: string) => void;
}

export const ProviderModelSubmenu: React.FC<ProviderModelSubmenuProps> = ({
  model, entries, selectedModelId, summary, isSelected, badges, itemStyle, itemRef, onChange, onPickModel,
}) => {
  const Icon = model.icon;
  const t = useI18nStore((s) => s.t);
  const handheld = useHandheld();

  return (
    <Menu.Sub floatingStrategy="fixed" position="left-start">
      <Menu.Sub.Target>
        <Menu.Sub.Item
          ref={itemRef}
          leftSection={<Icon size={15} />}
          closeMenuOnClick
          aria-current={isSelected ? 'true' : undefined}
          onClick={() => onChange(model.url)}
          rightSection={
            <Group gap={6} wrap="nowrap">
              {summary}
              {badges}
              {isSelected && <Check size={13} color="var(--mantine-color-accent-text)" />}
              {!handheld && <ChevronRight size={14} color="var(--mantine-color-dimmed)" />}
            </Group>
          }
          style={itemStyle}
        >
          {model.label}
          {}
          {isSelected && <VisuallyHidden>{` ${t('a11y.f.currentChoice')}`}</VisuallyHidden>}
        </Menu.Sub.Item>
      </Menu.Sub.Target>

      <Menu.Sub.Dropdown miw={180}>
        <Menu.RadioGroup value={selectedModelId}>
          {entries.map((entry) => (
            <Menu.RadioItem
              key={entry.id}
              value={entry.id}
              closeMenuOnClick
              onClick={() => {
                if (entry.id !== selectedModelId) onPickModel(entry.id);
                onChange(model.url);
              }}
            >
              {entry.label}
            </Menu.RadioItem>
          ))}
        </Menu.RadioGroup>
      </Menu.Sub.Dropdown>
    </Menu.Sub>
  );
};

export const SubmenuSummaryText: React.FC<{ text: string | null | undefined }> = ({ text }) => {
  if (!text) return null;
  return <Text span fz="var(--font-size-sm)" c="dimmed">{text}</Text>;
};
