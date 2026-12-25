import React from 'react';
import { Stack, Text } from '@mantine/core';
import { AppNumberInput } from '../../../components/AppNumberInput';
import { AppTextInput } from '../../../components/AppTextInput';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { SettingRow } from '../../../components/SettingRow';
import { ToggleSwitch } from '../../../components/ToggleSwitch';
import { actionDef, integerType, readFlag, type DeclaredType, type ParamDef, type ParamKind } from '../../../../../shared/actions';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import type { SkillConfigEditor, SkillConfigProps } from './types';

export const DECLARED_FORMS = ['youtube_info'] as const satisfies readonly DeclaredType[];

export const FORM_KINDS: readonly ParamKind['kind'][] = ['text', 'integer', 'enum', 'flag'];

function lineOf(key: string | undefined, step: SkillConfigProps['step'], t: SkillConfigProps['t']): string | undefined {
  if (!key) return undefined;
  return fillTemplate(t(key), { output: `{{${step.outputKey}}}`, flag: `{{${step.outputKey}.isFailed}}` });
}

function Field({ def, step, onChange, t }: { def: ParamDef } & SkillConfigProps): React.ReactElement | null {
  const raw = step.config[def.key] ?? '';
  const set = (value: string): void => onChange({ ...step.config, [def.key]: value });
  const label = t(def.labelKey);
  const description = lineOf(def.form?.descKey, step, t);
  const type = def.type;
  switch (type.kind) {
    case 'text':
      return (
        <AppTextInput
          label={label}
          description={description}
          placeholder={def.form?.placeholderKey ? t(def.form.placeholderKey) : undefined}
          value={raw}
          onChange={(e) => set(e.currentTarget.value)}
          size="sm"
        />
      );
    case 'integer': {
      const { min, max } = integerType(def);
      return (
        <AppNumberInput
          label={label}
          description={description}
          value={raw}
          onChange={(v) => set(v === '' ? '' : String(v))}
          min={min}
          max={max}
          allowDecimal={false}
          allowNegative={min < 0}
          size="sm"
        />
      );
    }
    case 'enum': {
      const options = type.values.map((value) => ({ value, label: def.form?.options?.[value] ? t(def.form.options[value]) : value }));
      const shown = raw.trim() === '' ? type.fallback : raw;
      const all = options.some((option) => option.value === shown) ? options : [...options, { value: shown, label: shown }];
      return <SelectDropdown label={label} description={description} options={all} value={shown} onChange={(value) => set(value ?? type.fallback)} size="sm" />;
    }
    case 'flag':
      return (
        <SettingRow
          label={label}
          hint={description}
          control={<ToggleSwitch aria-label={label} checked={readFlag(def, raw)} onChange={(e) => set(e.currentTarget.checked ? 'true' : 'false')} />}
        />
      );
    default:
      return null;
  }
}

export function declaredForm(type: (typeof DECLARED_FORMS)[number]): SkillConfigEditor {
  const action = actionDef(type);
  if (!action) throw new Error(`No declaration for "${type}"`);
  const Form: SkillConfigEditor = (props) => {
    const note = lineOf(action.formNoteKey, props.step, props.t);
    return (
      <Stack gap="xs">
        {action.params.map((def) => <Field key={def.key} def={def} {...props} />)}
        {note && <Text fz="xs" c="var(--text-muted)">{note}</Text>}
      </Stack>
    );
  };
  Form.displayName = `DeclaredForm(${type})`;
  return Form;
}
