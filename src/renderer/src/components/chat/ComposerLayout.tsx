import React, { cloneElement, useRef, useState } from 'react';
import { ActionIcon, Box, Flex, Paper, Stack, Tooltip } from '@mantine/core';
import { ArrowUp, Square } from 'lucide-react';
import { useComposerSwipe } from '../../hooks/useComposerSwipe';
import { useHandheld } from '../../hooks/useHandheld';
import { useI18nStore } from '../../store/i18nStore';
import { enterSends } from '../../utils/touch';
import { composerFrameStyle, frameClickFocusesPrompt } from './composerFrame';
import { ROW_GAP, ROW_PADDING, useOneRow } from './composerOneRow';

export const COMPOSER_MAX_WIDTH = 760;

const SEEN = 'var(--app-height, 100dvh)';
const AROUND_FIELD = '8.5rem';

export function composerFieldRows(handheld: boolean): object {
  return handheld
    ? { minRows: 1, maxRows: 7, styles: { input: { display: 'block', padding: '0.4375rem 0', maxHeight: `max(2.5rem, min(${SEEN} * 0.4, ${SEEN} - ${AROUND_FIELD}))` } } }
    : { minRows: 1, maxRows: 8, styles: { input: { display: 'block', maxHeight: `calc(${SEEN} * 0.4)` } } };
}

interface ComposerLayoutProps {
  temporary?: boolean;
  shell?: boolean;
  field: React.ReactElement;
  onFocusField: () => void;
  onPaste?: (event: React.ClipboardEvent<HTMLElement>) => void;
  suggestions?: React.ReactNode;
  above?: React.ReactNode;
  start?: React.ReactNode;
  options?: React.ReactNode;
  model?: React.ReactNode;
  beside?: React.ReactNode;
  note?: React.ReactNode;
  canSend: boolean;
  onSend: () => void;
  onStop?: () => void;
}

export const ComposerLayout: React.FC<ComposerLayoutProps> = ({
  temporary = false, shell = false, field, onFocusField, onPaste,
  suggestions, above, start, options, model, beside, note, canSend, onSend, onStop,
}) => {
  const t = useI18nStore((s) => s.t);
  const handheld = useHandheld();
  const [focused, setFocused] = useState(false);
  const [typing, setTyping] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const fits = useOneRow(row, !handheld);
  const oneRow = handheld ? !typing && !canSend : fits;
  const composer = useRef<HTMLDivElement>(null);
  useComposerSwipe(composer, handheld, onFocusField);

  const sendSize = handheld ? 36 : 34;
  const stopButton = onStop && (
    <Tooltip label={t('input.stop')} position="top">
      <ActionIcon onClick={onStop} aria-label={t('input.stop')} variant="filled" radius="xl" size={sendSize}>
        <Square size={12} fill="currentColor" strokeWidth={0} />
      </ActionIcon>
    </Tooltip>
  );
  const sendButton = (
    <Tooltip label={t('input.send')} position="top">
      <ActionIcon
        onClick={onSend}
        disabled={!canSend}
        aria-label={t('input.send')}
        variant="filled"
        radius="xl"
        size={sendSize}
        style={{
          ...(canSend ? {} : { background: 'var(--mantine-color-bg-tertiary)', color: 'var(--mantine-color-dimmed)' }),
          transition: 'background 0.15s ease',
        }}
      >
        <ArrowUp size={16} strokeWidth={2.5} />
      </ActionIcon>
    </Tooltip>
  );

  return (
    <Stack
      ref={composer}
      gap={4}
      bg="var(--page-bg)"
      p={handheld ? `${oneRow ? '0.875rem 0.875rem' : '8px 8px'} var(--foot-gap, 0.875rem)` : '12px 12px 8px'}
      w="100%"
      maw={COMPOSER_MAX_WIDTH}
      mx="auto"
      style={{ flexShrink: 0 }}
    >
      <Box pos="relative">
        {suggestions}
        <Paper
          shadow="none"
          radius={handheld ? '1.7rem' : '1.25rem'}
          bg="var(--mantine-color-default)"
          withBorder
          onFocusCapture={(event) => {
            setFocused(true);
            if (event.target instanceof HTMLTextAreaElement) setTyping(true);
          }}
          onBlurCapture={(event) => {
            setFocused(false);
            const to = event.relatedTarget;
            if (!(to instanceof Element && row.current?.contains(to))) setTyping(false);
          }}
          onClick={(event) => { if (frameClickFocusesPrompt(event)) onFocusField(); }}
          onPaste={onPaste}
          style={composerFrameStyle({ temporary, shell, focused })}
        >
          {above}
          {}
          <Box
            ref={row}
            style={{
              padding: handheld ? '0.4375rem' : ROW_PADDING,
              display: 'grid',
              alignItems: 'center',
              columnGap: ROW_GAP,
              gridTemplateColumns: oneRow ? 'auto minmax(0, 1fr) auto' : handheld ? 'minmax(0, 1fr) auto' : 'auto minmax(0, 1fr)',
              gridTemplateAreas: oneRow ? '"start field end"' : '"field field" "start end"',
            }}
          >
            <Box miw={0} p={oneRow ? 0 : '6px 8px 8px'} style={{ gridArea: 'field' }}>
              {}
              {cloneElement(field)}
            </Box>
            {}
            <Flex align="center" gap={6} miw={0} style={{ gridArea: 'start' }} onMouseDown={handheld ? (event) => event.preventDefault() : undefined}>
              {start}
              {}
              {handheld && <Flex align="center" gap={6} miw={0} display={oneRow ? 'none' : 'flex'}>{model}</Flex>}
            </Flex>
            <Flex align="center" gap={6} style={{ gridArea: 'end', justifySelf: 'end' }}>
              {stopButton}
              {}
              {(!stopButton || (canSend && !enterSends())) && sendButton}
            </Flex>
          </Box>
        </Paper>
        {beside}
      </Box>
      {handheld ? note : (
        <Flex align="center" justify="space-between" gap={12} px={11} mih={28}>
          <Flex align="center" miw={0}>{options ?? note}</Flex>
          <Flex align="center" gap={2} miw={0}>{model}</Flex>
        </Flex>
      )}
    </Stack>
  );
};
