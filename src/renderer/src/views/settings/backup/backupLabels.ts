import type { BackupCategoryId, BackupCategoryInfo, BackupImportResult } from '../../../../../shared/types';
import { fillTemplate } from '../../../../../shared/fillTemplate';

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

export function backupRestoreFailure(t: (key: string) => string, result: BackupImportResult): string {
  const failed = result.failed ?? [];
  if (failed.length === 0) return t('settings.backup.import.failed');
  const names = (ids: readonly BackupCategoryId[]): string => ids.map((id) => t(`settings.backup.category.${id}`)).join(', ');
  const stranded = result.stranded ?? [];
  const kept = failed.filter((id) => !stranded.some((item) => item.category === id));
  return [
    ...(kept.length > 0 ? [fillTemplate(t('settings.backup.import.categoriesFailed'), { categories: names(kept) })] : []),
    ...(stranded.length > 0
      ? [fillTemplate(t('settings.backup.import.categoriesStranded'), {
        categories: names(stranded.map((item) => item.category)),
        folders: stranded.map((item) => item.folder).join(', '),
      })]
      : []),
  ].join('\n');
}
