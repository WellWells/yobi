import React, { useEffect, useState } from 'react';
import { Stack } from '@mantine/core';
import { isComposingKey } from '../../../utils/imeKeys';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { SettingRow } from '../../../components/SettingRow';
import { useHandheld } from '../../../hooks/useHandheld';
import { AppTextInput } from '../../../components/AppTextInput';
import { imageTargetBytes } from '../../../../../shared/imageTools';

interface Props {
  value?: string;
  onChange: (value: string) => void;
  t: (key: string) => string;
  global?: boolean;
  disabled?: boolean;
}

export const ImageCompressionField: React.FC<Props> = ({ value = '', onChange, t, global, disabled }) => {
  const bytes = imageTargetBytes(value);
  const saved = bytes ? String(bytes / 1_000) : '500';
  const [input, setInput] = useState(saved);
  useEffect(() => { setInput(saved); }, [saved]);
  const modes = [...(global ? [] : ['inherit']), 'original', 'optimized', 'max', 'custom'];
  const label = t('imageTools.compression');
  const hint = t(global ? 'imageTools.globalHint' : 'imageTools.outputHint');
  const inRow = useHandheld() && Boolean(global);
  const choice = (
    <SelectDropdown
      {...(inRow ? { 'aria-label': label } : { label, description: hint })}
      options={modes.map((mode) => ({ value: mode, label: t(`imageTools.${mode}`) }))}
      value={bytes ? 'custom' : value || (global ? 'optimized' : 'inherit')}
      onChange={(mode) => onChange(mode === 'custom' ? '500KB' : mode === 'inherit' ? '' : mode)}
      disabled={disabled}
    />
  );
  return (
    <Stack gap={6}>
      {inRow ? <SettingRow label={label} hint={hint} control={choice} /> : choice}
      {bytes !== undefined && (
        <AppTextInput
          label={t('imageTools.limit')}
          value={input}
          disabled={disabled}
          inputMode="decimal"
          onChange={(e) => setInput(e.currentTarget.value)}
          onBlur={() => {
            if (input === saved) return;
            const next = `${input.trim()}KB`;
            if (imageTargetBytes(next)) onChange(next);
            else setInput(saved);
          }}
          onKeyDown={(event) => { if (!isComposingKey(event.nativeEvent) && event.key === 'Enter') event.currentTarget.blur(); }}
          error={!imageTargetBytes(`${input.trim()}KB`) ? t('imageTools.invalidSize') : undefined}
        />
      )}
    </Stack>
  );
};
