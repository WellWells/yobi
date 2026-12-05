import React from 'react';
import { TextInput, type TextInputProps } from '@mantine/core';
import { buildInputStyles, mergeInputStyles, type AppInputTone } from './inputStyles';
import { useFieldName } from './fieldLabel';

interface AppTextInputProps extends TextInputProps {
  tone?: AppInputTone;
  mono?: boolean;
  numeric?: boolean;
}

export const AppTextInput = React.forwardRef<HTMLInputElement, AppTextInputProps>(({
  tone = 'default',
  mono = false,
  numeric = false,
  styles,
  ...props
}, ref) => {
  const named = useFieldName(props);
  return (
    <TextInput
      ref={ref}
      size="sm"
      variant="default"
      styles={mergeInputStyles(buildInputStyles({ tone, mono, numeric }), styles)}
      spellCheck={mono ? false : undefined}
      {...named}
      {...props}
    />
  );
});

AppTextInput.displayName = 'AppTextInput';
