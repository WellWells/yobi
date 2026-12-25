import React from 'react';
import { Textarea, type TextareaProps } from '@mantine/core';
import { buildInputStyles, mergeInputStyles, type AppInputResize, type AppInputTone } from './inputStyles';
import { useFieldName } from './fieldLabel';
import { READING_TEXT_STYLE, WRITING_LINE } from '../styles/readingText';

type AppTextareaTone = AppInputTone | 'prompt';

interface AppTextareaProps extends TextareaProps {
  tone?: AppTextareaTone;
  mono?: boolean;
  resize?: AppInputResize;
}

const PROMPT_TEXTAREA_STYLES = {
  root: { width: '100%' },
  wrapper: { width: '100%' },
  input: {
    width: '100%',
    background: 'transparent',
    border: 'none',
    outline: 'none',
    boxShadow: 'none',
    color: 'var(--mantine-color-text)',
    fontSize: READING_TEXT_STYLE.fontSize,
    fontFamily: 'var(--font-sans)',
    lineHeight: WRITING_LINE,
    resize: 'none',
    padding: '2px 0',
  },
} satisfies NonNullable<TextareaProps['styles']>;

export const AppTextarea = React.forwardRef<HTMLTextAreaElement, AppTextareaProps>(({
  tone = 'default',
  mono = false,
  resize = 'none',
  styles,
  ...props
}, ref) => {
  const named = useFieldName(props);
  if (tone === 'prompt') {
    return (
      <Textarea
        ref={ref}
        unstyled
        autosize
        minRows={3}
        maxRows={3}
        styles={mergeInputStyles(PROMPT_TEXTAREA_STYLES, styles)}
        {...named}
        {...props}
      />
    );
  }

  return (
      <Textarea
        ref={ref}
        size="sm"
        variant="default"
        styles={mergeInputStyles(buildInputStyles({ tone, mono, resize }), styles)}
        spellCheck={mono ? false : undefined}
        {...named}
        {...props}
      />
    );
});

AppTextarea.displayName = 'AppTextarea';
