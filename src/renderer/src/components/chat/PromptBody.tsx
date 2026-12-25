import React, { useMemo } from 'react';
import { Box, Stack, Text } from '@mantine/core';
import { splitQuotedPrompt } from '../../utils/composerQuotes';
import { useTexRenderer, type TexRenderer } from '../../utils/katexRuntime';
import { promptMathSegments, type PromptSegment } from '../../utils/promptMath';
import { READING_TEXT_STYLE } from '../../styles/readingText';
import styles from './PromptBody.module.css';

interface PromptBodyProps {
  prompt: string;
  fw?: number;
}

const TEXT_STYLE = { whiteSpace: 'pre-wrap', wordBreak: 'break-word', overflowWrap: 'anywhere' } as const;

function renderSegments(segments: PromptSegment[], renderTex: TexRenderer): React.ReactNode[] {
  return segments.map((segment, index) => {
    if (segment.kind === 'text') return segment.value;
    const html = renderTex(segment.tex, segment.display);
    if (!html) return segment.source;
    return (
      <Box
        key={index}
        component="span"
        className={segment.display ? styles.display : undefined}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  });
}

export const PromptBody = React.memo<PromptBodyProps>(({ prompt, fw }) => {
  const { quotes, message } = useMemo(() => splitQuotedPrompt(prompt), [prompt]);
  const segments = useMemo(() => promptMathSegments(message), [message]);
  const renderTex = useTexRenderer(segments.some((segment) => segment.kind === 'math'));
  const content = useMemo(
    () => (renderTex ? renderSegments(segments, renderTex) : message),
    [renderTex, segments, message],
  );

  const body = message ? (
    <Text
      className="selectable"
      ff={READING_TEXT_STYLE.fontFamily}
      fz={READING_TEXT_STYLE.fontSize}
      lh={READING_TEXT_STYLE.lineHeight}
      fw={fw}
      c="var(--text-primary)"
      style={TEXT_STYLE}
    >
      {content}
    </Text>
  ) : null;

  if (quotes.length === 0) return body;

  return (
    <Stack gap={8}>
      {quotes.map((quote, index) => (
        <Text
          key={`${index}-${quote.slice(0, 24)}`}
          className="selectable"
          pl={10}
          ff={READING_TEXT_STYLE.fontFamily}
          fz="var(--font-size-base)"
          lh={1.6}
          c="var(--text-muted)"
          style={{ ...TEXT_STYLE, borderLeft: '2px solid var(--border)' }}
        >
          {quote}
        </Text>
      ))}
      {body}
    </Stack>
  );
});
