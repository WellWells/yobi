import { knowledgeApi } from '../../api/electronApi';
import { showAppNotice } from '../../hooks/useUiNotifications';
import { useKnowledgeStore } from '../../store/useKnowledgeStore';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { pathsOf } from '../../utils/deviceFiles';

export async function importPathsIntoKnowledgeBase(kbId: string, paths: string[], t: (key: string) => string, lost = 0): Promise<boolean> {
  if (paths.length + lost === 0) return false;
  const result = paths.length === 0 ? { added: 0, skipped: 0, failed: 0 } : await knowledgeApi.importFiles(kbId, paths).catch(() => null);
  if (!result) return false;
  const name = useKnowledgeStore.getState().bases.find((kb) => kb.id === kbId)?.name ?? '';
  if (result.added > 0) {
    showAppNotice({ level: 'success', message: fillTemplate(t('kb.page.imported'), { count: String(result.added), name }) });
  }
  const left = result.skipped + result.failed + lost;
  if (left > 0) {
    showAppNotice({ level: 'warning', message: fillTemplate(t('kb.page.importSkipped'), { count: String(left) }) });
  }
  return result.added > 0;
}

export async function importIntoKnowledgeBase(kbId: string, files: File[], t: (key: string) => string): Promise<boolean> {
  const paths = await pathsOf(files);
  return importPathsIntoKnowledgeBase(kbId, paths, t, files.length - paths.length);
}
