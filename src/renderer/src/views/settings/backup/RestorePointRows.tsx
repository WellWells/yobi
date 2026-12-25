import React, { useEffect, useMemo, useState } from 'react';
import { ActionIcon, Group, Tooltip } from '@mantine/core';
import { Trash } from 'lucide-react';
import { AppButton } from '../../../components/AppButton';
import { WebDialog } from '../../../components/WebDialog';
import { AtComputer, SettingDivider, SettingRow, StatusLine } from '../components';
import { backupApi } from '../../../api/electronApi';
import { useI18nStore } from '../../../store/i18nStore';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import type { BackupImportResult, RestorePointInfo } from '../../../../../shared/types';
import { putBackOutcome, restorePointText } from './backupLabels';

interface Props {
  t: (key: string) => string;
  onRestored: (result: BackupImportResult) => Promise<void> | void;
}

type Asking = { kind: 'putBack' | 'delete'; point: RestorePointInfo } | null;
type Outcome = { tone: 'success' | 'warning' | 'error'; text: string } | null;

export const RestorePointRows: React.FC<Props> = ({ t, onRestored }) => {
  const locale = useI18nStore((s) => s.locale);
  const [points, setPoints] = useState<RestorePointInfo[]>([]);
  const [asking, setAsking] = useState<Asking>(null);
  const [busyId, setBusyId] = useState('');
  const [outcome, setOutcome] = useState<Outcome>(null);

  useEffect(() => {
    let live = true;
    void backupApi.restorePoints().then((next) => { if (live) setPoints(next); }).catch(() => undefined);
    const off = backupApi.onRestorePointsChanged((next) => setPoints(next));
    return () => {
      live = false;
      off();
    };
  }, []);

  const rows = useMemo(() => points.map((point) => ({ point, text: restorePointText(t, locale, point) })), [points, t, locale]);

  const putBack = async (point: RestorePointInfo): Promise<void> => {
    setBusyId(point.id);
    setOutcome(null);
    try {
      const result = await backupApi.putBack(point.id);
      if (result.restored.length > 0) await Promise.resolve(onRestored(result)).catch(() => undefined);
      setOutcome(putBackOutcome(t, result, restorePointText(t, locale, point).date));
    } catch {
      setOutcome({ tone: 'error', text: t('settings.backup.import.failed') });
    } finally {
      setBusyId('');
    }
  };

  const remove = async (point: RestorePointInfo): Promise<void> => {
    setOutcome(null);
    const gone = await backupApi.deleteRestorePoint(point.id).catch(() => false);
    if (!gone) setOutcome({ tone: 'error', text: t('settings.backup.restorePoint.deleteFailed') });
  };

  const confirm = (): void => {
    const asked = asking;
    setAsking(null);
    if (!asked) return;
    if (asked.kind === 'putBack') void putBack(asked.point);
    else void remove(asked.point);
  };

  if (rows.length === 0 && !outcome) return null;
  const askedText = asking ? restorePointText(t, locale, asking.point) : null;

  return (
    <>
      {rows.map(({ point, text }) => (
        <React.Fragment key={point.id}>
          <SettingDivider my={0} />
          <SettingRow
            sub
            label={text.label}
            hint={text.hint}
            control={(
              <AtComputer as="word">
                <Group gap={8} wrap="nowrap">
                  <AppButton
                    variant="default"
                    loading={busyId === point.id}
                    disabled={busyId !== '' && busyId !== point.id}
                    onClick={() => setAsking({ kind: 'putBack', point })}
                  >
                    {t('settings.backup.restorePoint.putBack')}
                  </AppButton>
                  <Tooltip label={t('settings.backup.restorePoint.delete')} position="bottom">
                    <ActionIcon
                      variant="subtle"
                      color="red"
                      size={30}
                      disabled={busyId !== ''}
                      aria-label={fillTemplate(t('common.labelValue'), { label: t('settings.backup.restorePoint.delete'), value: text.label })}
                      onClick={() => setAsking({ kind: 'delete', point })}
                    >
                      <Trash size={15} />
                    </ActionIcon>
                  </Tooltip>
                </Group>
              </AtComputer>
            )}
          />
        </React.Fragment>
      ))}
      {outcome && <StatusLine tone={outcome.tone}>{outcome.text}</StatusLine>}
      <WebDialog
        open={asking !== null}
        title={asking?.kind === 'delete' ? t('settings.backup.restorePoint.deleteTitle') : t('settings.backup.restorePoint.putBackTitle')}
        description={askedText
          ? fillTemplate(
            t(asking?.kind === 'delete' ? 'settings.backup.restorePoint.deleteDetail' : 'settings.backup.restorePoint.putBackDetail'),
            { categories: askedText.categories, date: askedText.date },
          )
          : ''}
        confirmText={asking?.kind === 'delete' ? t('common.delete') : t('settings.backup.restorePoint.putBack')}
        cancelText={t('dialog.cancel')}
        danger={asking?.kind === 'delete'}
        onConfirm={confirm}
        onCancel={() => setAsking(null)}
      />
    </>
  );
};
