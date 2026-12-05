import React, { useEffect, useState } from 'react';
import { Anchor, Flex, Group, Stack, Text } from '@mantine/core';
import { Brain, TriangleExclamationPoint } from 'lucide-react';
import { canUndoMemoryNote, MEMORY_NOTE_KEYS, normalizeMemoryNotes } from '../../../../shared/userMemory';
import type { MemoryNote } from '../../../../shared/userMemory';
import { userMemoryApi } from '../../api/electronApi';
import { useAppStore } from '../../store/appStore';
import { useUserMemoryStore } from '../../store/userMemoryStore';
import { fillTemplate } from '../../../../shared/fillTemplate';

const NOTE_LINE_HEIGHT = 'calc(var(--font-size-sm) * 1.55)';

interface Props {
  raw: unknown;
  t: (key: string) => string;
}

function openCuration(focus: string): void {
  useUserMemoryStore.getState().requestCurate(focus);
  useAppStore.getState().openSettingsCategory('memory');
}

function noteText(note: MemoryNote, t: (key: string) => string): string {
  if (note.op === 'review' && !note.text) return t('memory.note.reviewAll');
  return fillTemplate(t(MEMORY_NOTE_KEYS[note.op]), { text: note.text });
}

export const MemoryNotes: React.FC<Props> = ({ raw, t }) => {
  const notes = normalizeMemoryNotes(raw);
  const entries = useUserMemoryStore((s) => s.snapshot?.entries ?? null);
  const [pending, setPending] = useState<number | null>(null);

  useEffect(() => {
    if (notes.length > 0) useUserMemoryStore.getState().initialize();
  }, [notes.length]);

  if (notes.length === 0) return null;

  const undo = (note: MemoryNote, index: number): void => {
    setPending(index);
    void userMemoryApi.undo(note)
      .then((result) => useUserMemoryStore.getState().apply(result.snapshot))
      .finally(() => setPending(null));
  };

  return (
    <Stack gap={2} mt={8}>
      {notes.map((note, index) => {
        const undoable = entries !== null && canUndoMemoryNote(note, entries);
        const full = note.op === 'full';
        const review = note.op === 'review';
        return (
          <Group key={`${note.op}-${note.id ?? ''}-${index}`} gap={6} wrap="nowrap" align="flex-start">
            <Flex h={NOTE_LINE_HEIGHT} align="center" c={full ? 'var(--warning-text)' : 'dimmed'} style={{ flexShrink: 0 }}>
              {full ? <TriangleExclamationPoint size={13} /> : <Brain size={13} />}
            </Flex>
            <Text fz="var(--font-size-sm)" lh={NOTE_LINE_HEIGHT} c={full ? 'var(--warning-text)' : 'dimmed'} style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              {noteText(note, t)}
              {(review || full) && (
                <>
                  {' · '}
                  <Anchor component="button" type="button" fz="inherit" onClick={() => openCuration(review ? note.text : '')}>
                    {t(review ? 'memory.note.review.start' : 'memory.note.tidy')}
                  </Anchor>
                </>
              )}
              {undoable && (
                <>
                  {' · '}
                  <Anchor
                    component="button"
                    type="button"
                    fz="inherit"
                    disabled={pending !== null}
                    onClick={() => undo(note, index)}
                  >
                    {t('memory.note.undo')}
                  </Anchor>
                </>
              )}
              {index === notes.length - 1 && !review && (
                <>
                  {' · '}
                  <Anchor component="button" type="button" fz="inherit" onClick={() => useAppStore.getState().openSettingsCategory('memory')}>
                    {t('memory.note.manage')}
                  </Anchor>
                </>
              )}
            </Text>
          </Group>
        );
      })}
    </Stack>
  );
};
