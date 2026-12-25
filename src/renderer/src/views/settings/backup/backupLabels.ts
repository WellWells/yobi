import type { BackupCategoryId, BackupCategoryInfo, BackupImportResult, RestorePointInfo } from '../../../../../shared/types';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { listNames } from '../../../utils/listNames';

function dated(iso: string, locale: string, withTime: boolean): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric', month: 'numeric', day: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
  }).format(date);
}

export function restorePointText(
  t: (key: string) => string,
  locale: string,
  point: RestorePointInfo,
): { label: string; hint: string; date: string; categories: string } {
  const date = dated(point.createdAt, locale, true);
  const categories = listNames(point.categories.map((id) => t(`settings.backup.category.${id}`)), locale);
  return {
    date,
    categories,
    label: fillTemplate(t('settings.backup.restorePoint.label'), { date }),
    hint: fillTemplate(t('settings.backup.restorePoint.hint'), { categories, date: dated(point.expiresAt, locale, false) }),
  };
}

export const UNCOUNTED_BACKUP_CATEGORIES: ReadonlySet<BackupCategoryId> = new Set<BackupCategoryId>([
  'config',
  'userMemory',
  'history',
]);

export function backupCountLabel(
  t: (key: string) => string,
  id: BackupCategoryId,
  info?: BackupCategoryInfo,
): string {
  if (!info?.available) return t('settings.backup.unavailable');
  if (UNCOUNTED_BACKUP_CATEGORIES.has(id)) return '';
  return fillTemplate(t(`settings.backup.count.${id}`), { count: String(info.count) });
}

export function backupImpactLabel(
  t: (key: string) => string,
  id: BackupCategoryId,
  incoming: number,
  current: number,
): string {
  if (UNCOUNTED_BACKUP_CATEGORIES.has(id)) return t(`settings.backup.impact.${id}`);
  return fillTemplate(t(id === 'outputs' ? 'settings.backup.impact.outputs' : 'settings.backup.impact.replace'), { incoming: String(incoming), current: String(current) });
}

export function putBackOutcome(
  t: (key: string) => string,
  result: BackupImportResult,
  date: string,
): { tone: 'success' | 'warning' | 'error'; text: string } {
  const lost = [
    ...(result.lostSecrets ? [t('settings.backup.restorePoint.lostSecrets')] : []),
    ...(result.foldersNotWritten ? [t('settings.backup.import.foldersKept')] : []),
  ];
  if (!result.ok) return { tone: 'error', text: [backupRestoreFailure(t, result), ...lost].join('\n') };
  const done = fillTemplate(t('settings.backup.restorePoint.done'), { date });
  return { tone: lost.length > 0 ? 'warning' : 'success', text: [done, ...lost].join('\n') };
}

export function backupRestoreNotes(t: (key: string) => string, result: BackupImportResult): string[] {
  return [
    ...(result.flowsPaused ? [fillTemplate(t('settings.backup.import.flowsPaused'), { count: String(result.flowsPaused) })] : []),
    ...(result.foldersNotWritten ? [t('settings.backup.import.foldersKept')] : []),
  ];
}

export function backupRestoreFailure(t: (key: string) => string, result: BackupImportResult): string {
  if (result.error === 'not-kept') {
    const files = result.unreadable ?? [];
    return files.length > 0
      ? fillTemplate(t('settings.backup.import.notKeptUnreadable'), { count: String(files.length), files: files.join(t('common.listSeparator')) })
      : t('settings.backup.import.notKept');
  }
  if (result.error === 'too-large') return t('settings.backup.import.tooLarge');
  if (result.error === 'busy') return t('settings.backup.import.busy');
  if (result.error === 'gone') return t('settings.backup.restorePoint.gone');
  const failed = result.failed ?? [];
  if (failed.length === 0) return t('settings.backup.import.failed');
  const names = (ids: readonly BackupCategoryId[]): string => ids.map((id) => t(`settings.backup.category.${id}`)).join(t('common.listSeparator'));
  const stranded = result.stranded ?? [];
  const kept = failed.filter((id) => !stranded.some((item) => item.category === id));
  return [
    ...(kept.length > 0 ? [fillTemplate(t('settings.backup.import.categoriesFailed'), { categories: names(kept) })] : []),
    ...(stranded.length > 0
      ? [fillTemplate(t('settings.backup.import.categoriesStranded'), {
        categories: names(stranded.map((item) => item.category)),
        folders: stranded.map((item) => item.folder).join(t('common.listSeparator')),
      })]
      : []),
  ].join('\n');
}
