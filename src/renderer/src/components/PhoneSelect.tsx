import React, { use } from 'react';
import { NativeSelect } from '@mantine/core';
import type { NativeSelectProps } from '@mantine/core';
import { ChevronsUpDown } from 'lucide-react';
import { FieldLabelContext, fieldNameProps } from './fieldLabel';
import styles from './PhoneSelect.module.css';

interface PhoneSelectProps extends Omit<NativeSelectProps, 'data' | 'onChange' | 'value'> {
  value: string | null | undefined;
  options: Extract<NativeSelectProps['data'], readonly unknown[]>;
  placeholder?: string;
  onChange: (value: string) => void;
}

export const PhoneSelect: React.FC<PhoneSelectProps> = ({ value, options, placeholder, onChange, ...rest }) => {
  const labelId = use(FieldLabelContext);
  const blank = !value && !options.some((option) => typeof option === 'object' && 'value' in option && option.value === '');
  return (
    <NativeSelect
      {...rest}
      {...fieldNameProps(labelId, rest)}
      data-row-value=""
      wrapperProps={{ 'data-row-value': '' }}
      classNames={{ input: styles.field, section: styles.mark }}
      rightSection={<ChevronsUpDown size={15} aria-hidden />}
      rightSectionPointerEvents="none"
      value={value ?? ''}
      data={blank ? [{ value: '', label: placeholder ?? '', disabled: true }, ...options] : options}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  );
};
