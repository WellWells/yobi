import React from 'react';
import { ActionIcon, Box, Group, Text, Tooltip } from '@mantine/core';
import { RotateCcw } from 'lucide-react';
import { AppButton } from '../AppButton';
import { AppTextInput } from '../AppTextInput';
import { ShortcutHint } from '../ShortcutHint';
import { MIN_TARGET_PX } from '../a11y';
import { useComboRecorder } from '../../shortcuts/useComboRecorder';
import type { ComboRecorder } from '../../shortcuts/useComboRecorder';
import { comboRelation } from '../../../../shared/shortcuts';
import { fillTemplate } from '../../../../shared/fillTemplate';
import type { ShortcutDef } from '../../../../shared/shortcuts';

export const CAPSULE_MIN_WIDTH = 132;
export const CAPSULE_PAD = 8;
const RESET_WIDTH = 26;

export type ShortcutRowLevel = 'warn' | 'refuse';

export interface ShortcutNote {
  level: ShortcutRowLevel | 'info';
  text: string;
}

type Translate = (key: string, fallback?: string) => string;

export function useShortcutRecorder(onCommit?: (combo: string) => void): ComboRecorder {
  return useComboRecorder({
    onCommit: (combo) => onCommit?.(combo),
    allowBareKeys: true,
    clearable: true,
  });
}

export function shortcutNote(
  recorder: Pick<ComboRecorder, 'recording' | 'rejected'>,
  message: ShortcutNote | null,
  t: Translate,
): ShortcutNote | null {
  if (recorder.rejected) return { level: 'refuse', text: t('settings.shortcut.needsModifier') };
  if (recorder.recording) return { level: 'info', text: t('settings.shortcut.recordingCue') };
  return message;
}

interface CombosProps {
  def: ShortcutDef;
  combos: readonly string[];
  primaryMuted: boolean;
  t: Translate;
}

export const ShortcutCombos: React.FC<CombosProps> = ({ def, combos, primaryMuted, t }) => {
  const separator = t(comboRelation(def) === 'each' ? 'settings.shortcut.separator.each' : 'settings.shortcut.separator.or');
  return (
    <>
      {combos.map((combo, index) => (
        <React.Fragment key={combo}>
          {index > 0 && (
            <Text component="span" fz="var(--font-size-xs)" c="var(--text-muted)" style={{ flexShrink: 0 }}>
              {separator}
            </Text>
          )}
          <ShortcutHint combo={combo} muted={index === 0 ? primaryMuted : true} />
        </React.Fragment>
      ))}
    </>
  );
};

interface ControlProps {
  def: ShortcutDef;
  label: string;
  combos: readonly string[];
  modified?: boolean;
  recorder: ComboRecorder;
  t: Translate;
  onStartRecording?: () => void;
  onReset?: () => void;
}

export const ShortcutRecorderControl: React.FC<ControlProps> = ({
  def, label, combos, modified, recorder, t, onStartRecording, onReset,
}) => {
  const resetLabel = t('settings.shortcut.resetRow');
  const capsuleId = React.useId();
  const actionId = React.useId();
  return (
    <Group gap={8} wrap="nowrap" style={{ flexShrink: 0 }}>
      <Box w={RESET_WIDTH} style={{ flexShrink: 0, display: 'flex', justifyContent: 'center' }}>
        {modified && onReset && !recorder.recording && (
          <Tooltip label={resetLabel} position="top" withArrow>
            <ActionIcon variant="subtle" size={MIN_TARGET_PX} onClick={onReset} aria-label={resetLabel}>
              <RotateCcw size={12} />
            </ActionIcon>
          </Tooltip>
        )}
      </Box>
      <Box miw={CAPSULE_MIN_WIDTH} style={{ flexShrink: 0 }}>
        {recorder.recording ? (
          <AppTextInput
            readOnly
            autoFocus
            mono
            size="xs"
            tone={recorder.rejected ? 'default' : 'recording'}
            value={recorder.draft}
            aria-label={t('settings.shortcut.recordingCue')}
            onKeyDown={recorder.handleKeyDown}
            onBlur={recorder.stop}
          />
        ) : (
          <>
          <Text component="span" id={actionId} hidden>{fillTemplate(t('a11y.e.shortcut.record'), { action: label })}</Text>
          <AppButton
            id={capsuleId}
            variant="subtle"
            size="xs"
            fullWidth
            justify="flex-end"
            px={CAPSULE_PAD}
            onClick={() => { onStartRecording?.(); recorder.start(); }}
            aria-labelledby={`${capsuleId} ${actionId}`}
          >
            {combos.length > 0 ? (
              <Group gap={6} wrap="nowrap" justify="flex-end">
                <ShortcutCombos def={def} combos={combos} primaryMuted={false} t={t} />
              </Group>
            ) : (
              <Text fz="var(--font-size-xs)" c="dimmed">{t('settings.shortcut.unbound')}</Text>
            )}
          </AppButton>
          </>
        )}
      </Box>
    </Group>
  );
};

const NOTE_COLOR: Record<ShortcutNote['level'], string> = {
  refuse: 'var(--error-text)',
  warn: 'var(--warning-text)',
  info: 'var(--text-muted)',
};

export const ShortcutNoteLine: React.FC<{ note: ShortcutNote | null }> = ({ note }) => (
  <Box
    style={{
      display: 'grid',
      gridTemplateRows: note ? '1fr' : '0fr',
      transition: 'grid-template-rows 160ms ease',
    }}
  >
    <Box style={{ minHeight: 0, overflow: 'hidden' }}>
      <Text fz="var(--font-size-xs)" pb={6} c={note ? NOTE_COLOR[note.level] : undefined}>
        {note?.text ?? ''}
      </Text>
    </Box>
  </Box>
);
