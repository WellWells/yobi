import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { Box, Flex, Group, Stack, Text, Checkbox } from '@mantine/core';
import { Download, FileArchive } from 'lucide-react';
import { AppButton } from '../../../components/AppButton';
import { AppModal } from '../../../components/AppModal';
import { backupApi, systemApi } from '../../../api/electronApi';
import { BACKUP_CATEGORY_IDS } from '../../../../../shared/types';
import type {
  BackupCategoryId,
  BackupImportResult,
  BackupInspectResult,
} from '../../../../../shared/types';
import { Z_MODAL } from '../../../config/zLayers';
import { useI18nStore } from '../../../store/i18nStore';
import { backupImpactLabel, backupRestoreFailure, backupRestoreNotes } from './backupLabels';
import { baseNameOf } from '../../../../../shared/conversationMove';
import { formatCardTime } from '../../../../../shared/captureCard';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { RESTORE_POINT_CAP, RESTORE_POINT_DAYS } from '../../../../../shared/restorePoints';

interface Props {
  open: boolean;
  t: (key: string) => string;
  onClose: () => void;
  onImported: (result: BackupImportResult) => Promise<void> | void;
}

export const BackupImportModal: React.FC<Props> = ({ open, t, onClose, onImported }) => {
  const locale = useI18nStore((s) => s.locale);
  const [zipPath, setZipPath] = useState('');
  const [inspect, setInspect] = useState<BackupInspectResult | null>(null);
  const [selected, setSelected] = useState<Set<BackupCategoryId>>(new Set());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const reading = useRef(0);

  const reset = useCallback(() => {
    reading.current += 1;
    setZipPath('');
    setInspect(null);
    setSelected(new Set());
    setError('');
    setBusy(false);
    setNotes([]);
  }, []);

  useEffect(() => {
    if (open) reset();
  }, [open, reset]);

  const inspectPath = useCallback(async (path: string) => {
    reading.current += 1;
    const mine = reading.current;
    if (!path) {
      setError(t('settings.backup.import.invalid'));
      return;
    }
    setError('');
    const result = await backupApi.inspect(path);
    if (reading.current !== mine) return;
    if (!result.valid || result.items.length === 0) {
      setError(result.error === 'too-large' ? t('settings.backup.import.tooLarge') : t('settings.backup.import.invalid'));
      return;
    }
    setZipPath(path);
    setInspect(result);
    setSelected(new Set(result.items.map((item) => item.id)));
  }, [t]);

  const handleChoose = useCallback(async () => {
    const picked = await systemApi.selectPath({
      mode: 'file',
      filters: [{ name: 'Zip', extensions: ['zip'] }],
    });
    if (!picked) return;
    await inspectPath(picked.path);
  }, [inspectPath]);

  const onDrop = useCallback((files: File[]) => {
    const file = files[0];
    if (!file) return;
    void inspectPath(systemApi.getPathForFile(file));
  }, [inspectPath]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { 'application/zip': ['.zip'], 'application/x-zip-compressed': ['.zip'] },
    multiple: false,
    noKeyboard: true,
  });

  const toggle = useCallback((id: BackupCategoryId) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleRestore = useCallback(async () => {
    if (!zipPath || selected.size === 0) return;
    setBusy(true);
    setError('');
    try {
      const ordered = BACKUP_CATEGORY_IDS.filter((id) => selected.has(id));
      const result = await backupApi.import(zipPath, ordered);
      if (result.restored.length > 0) {
        try {
          await onImported(result);
        } catch {
        }
      }
      const left = backupRestoreNotes(t, result);
      if (!result.ok) {
        setError([backupRestoreFailure(t, result), ...left].join('\n'));
        if (result.failed?.length) setSelected(new Set(result.failed));
        return;
      }
      if (left.length > 0) {
        setNotes(left);
        return;
      }
      onClose();
    } finally {
      setBusy(false);
    }
  }, [zipPath, selected, onImported, onClose, t]);

  const metaLine = inspect
    ? fillTemplate(t('settings.backup.import.meta'), { date: formatCardTime(inspect.createdAt ?? '', locale) || '—', version: inspect.appVersion ?? '—' })
    : '';

  return (
    <AppModal
      opened={open}
      onClose={onClose}
      title={notes.length > 0 ? t('settings.backup.import.doneTitle') : inspect ? t('settings.backup.import.warningTitle') : t('settings.backup.import.title')}
      icon={<Download size={16} />}
      size="md"
      zIndex={Z_MODAL}
    >
      {notes.length > 0 ? (
        <Stack gap="md">
          {notes.map((note) => <Text key={note} fz="sm">{note}</Text>)}
          <Group justify="flex-end">
            <AppButton variant="filled" onClick={onClose}>{t('settings.backup.import.close')}</AppButton>
          </Group>
        </Stack>
      ) : !inspect ? (
        <Stack gap="md">
          <Box {...getRootProps()}>
            <input {...getInputProps()} />
            <Flex
              direction="column"
              align="center"
              justify="center"
              gap="sm"
              py={32}
              px={20}
              style={{
                border: '2px dashed var(--mantine-color-default-border)',
                borderRadius: 'var(--mantine-radius-md)',
                background: isDragActive ? 'var(--mantine-color-accent-dim)' : 'var(--mantine-color-default)',
              }}
            >
              <FileArchive size={32} color="var(--mantine-color-dimmed)" />
              <Text fz="sm" c="dimmed" ta="center">{t('settings.backup.import.drop')}</Text>
            </Flex>
          </Box>
          <Group justify="center">
            <AppButton
              variant="default"
              leftSection={<Download size={14} />}
              onClick={() => { void handleChoose(); }}
            >
              {t('settings.backup.import.choose')}
            </AppButton>
          </Group>
          {error && <Text fz="xs" c="var(--error-text)" ta="center">{error}</Text>}
        </Stack>
      ) : (
        <Stack gap="md">
          <Stack gap={2}>
            <Text fz="sm" fw={600} style={{ wordBreak: 'break-word' }}>{baseNameOf(zipPath)}</Text>
            <Text fz="xs" c="dimmed">{metaLine}</Text>
          </Stack>
          <Text fz="sm" c="var(--error-text)">
            {fillTemplate(t('settings.backup.import.warningDesc'), { days: String(RESTORE_POINT_DAYS), count: String(RESTORE_POINT_CAP) })}
          </Text>

          <Stack gap={10}>
            {inspect.items.map((item) => (
              <Checkbox
                key={item.id}
                checked={selected.has(item.id)}
                onChange={() => toggle(item.id)}
                label={
                  <Stack gap={0}>
                    <Text fz="sm">{t(`settings.backup.category.${item.id}`)}</Text>
                    <Text fz="xs" c={item.id === 'outputs' ? 'var(--error-text)' : 'dimmed'}>
                      {backupImpactLabel(t, item.id, item.incomingCount, item.currentCount)}
                    </Text>
                  </Stack>
                }
              />
            ))}
          </Stack>

          <Text fz="xs" c="dimmed">{t('settings.backup.secretsNote')}</Text>

          <Group justify="space-between">
            <AppButton variant="default" onClick={reset} disabled={busy}>
              {t('settings.backup.import.back')}
            </AppButton>
            <AppButton
              variant="filled"
              color="red"
              leftSection={<Download size={14} />}
              loading={busy}
              disabled={selected.size === 0}
              onClick={() => { void handleRestore(); }}
            >
              {t('settings.backup.import.submit')}
            </AppButton>
          </Group>
          {}
          {error && (
            <Text className="selectable" fz="xs" c="var(--error-text)" style={{ whiteSpace: 'pre-line', wordBreak: 'break-word' }}>
              {error}
            </Text>
          )}
        </Stack>
      )}
    </AppModal>
  );
};
