import React from 'react';
import { Group, Input, Pill, Stack, Text } from '@mantine/core';
import { Menu } from '../../../components/AppMenu';
import { Check, Plus } from 'lucide-react';
import {
  DEFAULT_LOW_BATTERY_PERCENT,
  SYSINFO_CATEGORY_ORDER,
  SYSINFO_FIELDS,
  SYSINFO_LIVE_FIELDS,
  SYSINFO_PROBE_FIELDS,
  resolveSysInfoSelection,
} from '../../../../../shared/sysinfoFields';
import { PROVIDER_DROPDOWN_MAX_HEIGHT } from '../../../config/models';
import { AppButton } from '../../../components/AppButton';
import { AppNumberInput } from '../../../components/AppNumberInput';
import { AppSegmentedControl } from '../../../components/AppSegmentedControl';
import type { SkillConfigProps } from './types';
import { fillTemplate } from '../../../../../shared/fillTemplate';

export function sysinfoFieldCost(key: string): 'online' | 'slow' | null {
  if (key === 'publicIp') return 'online';
  return SYSINFO_PROBE_FIELDS.has(key) && !SYSINFO_LIVE_FIELDS.has(key) ? 'slow' : null;
}

export const SysInfoConfig: React.FC<SkillConfigProps> = ({ step, onChange, t }) => {
  const selected = resolveSysInfoSelection(step.config);
  const selectedSet = new Set(selected);
  const fieldLabel = (key: string): string => t(`flow.skill.sysinfo.field.${key}`);

  const writeSelection = (keys: string[]): void => {
    const next: Record<string, string> = { ...step.config, fields: keys.join(',') };
    delete next.includeGpu;
    delete next.includePublicIp;
    onChange(next);
  };

  const toggleField = (key: string, checked: boolean): void => {
    writeSelection(checked ? [...selected, key] : selected.filter((k) => k !== key));
  };

  return (
    <Stack gap="xs">
      <Stack gap={6}>
        <Group justify="space-between" align="center">
          <Input.Label>{t('flow.skill.sysinfo.fields')}</Input.Label>
          {}
          <Menu
            position="bottom-end"
            withinPortal
            closeOnItemClick={false}
            checkIcon={<Check size={14} />}
            styles={{ dropdown: { maxHeight: PROVIDER_DROPDOWN_MAX_HEIGHT, overflowY: 'auto' } }}
          >
            <Menu.Target>
              <AppButton variant="light" size="xs" leftSection={<Plus size={13} />}>
                {t('flow.skill.sysinfo.addField')}
              </AppButton>
            </Menu.Target>
            <Menu.Dropdown>
              {SYSINFO_CATEGORY_ORDER.map((category) => {
                const items = SYSINFO_FIELDS.filter((f) => f.category === category);
                return (
                  <React.Fragment key={category}>
                    <Menu.Label>{t(`flow.skill.sysinfo.category.${category}`)}</Menu.Label>
                    {items.map((f) => {
                      const cost = sysinfoFieldCost(f.key);
                      const checked = selectedSet.has(f.key);
                      return (
                        <Menu.CheckboxItem
                          key={f.key}
                          checked={checked}
                          disabled={checked && selected.length === 1}
                          onChange={(next) => toggleField(f.key, next)}
                          rightSection={cost ? (
                            <Text fz="xs" c="var(--text-muted)" data-field-cost={cost}>{t(`flow.skill.sysinfo.cost.${cost}`)}</Text>
                          ) : undefined}
                        >
                          {fieldLabel(f.key)}
                        </Menu.CheckboxItem>
                      );
                    })}
                  </React.Fragment>
                );
              })}
            </Menu.Dropdown>
          </Menu>
        </Group>

        {selected.length > 0 ? (
          <Pill.Group>
            {selected.map((key) => (
              <Pill
                key={key}
                withRemoveButton={selected.length > 1}
                onRemove={() => toggleField(key, false)}
              >
                {fieldLabel(key)}
              </Pill>
            ))}
          </Pill.Group>
        ) : (
          <Text fz="xs" c="var(--warning-text)">{t('flow.skill.sysinfo.fields.empty')}</Text>
        )}
      </Stack>

      {(selectedSet.has('lowBatteryDevices') || selectedSet.has('deviceBatteryList')) && (
        <AppNumberInput
          label={t('flow.skill.sysinfo.lowBattery')}
          description={t('flow.skill.sysinfo.lowBattery.hint')}
          value={step.config.lowBatteryPercent ?? String(DEFAULT_LOW_BATTERY_PERCENT)}
          onChange={(value) => onChange({ ...step.config, lowBatteryPercent: String(value) })}
          size="sm"
          min={1}
          max={100}
          step={5}
          allowDecimal={false}
          allowNegative={false}
        />
      )}

      <Input.Wrapper label={t('flow.skill.sysinfo.format')}>
        <AppSegmentedControl
          value={step.config.format === 'json' ? 'json' : 'text'}
          onChange={(value) => onChange({ ...step.config, format: value })}
          options={[
            { value: 'text', label: t('flow.skill.sysinfo.format.text') },
            { value: 'json', label: t('flow.skill.sysinfo.format.json') },
          ]}
          size="sm"
        />
      </Input.Wrapper>

      <Text fz="xs" c="var(--text-muted)">
        {fillTemplate(t('flow.skill.browser.outputHint'), { outputKey: `{{${step.outputKey}}}` })}
        {selected[0] ? fillTemplate(t('flow.skill.sysinfo.fieldHint'), { token: `{{${step.outputKey}.${selected[0]}}}` }) : ''}
      </Text>
    </Stack>
  );
};
