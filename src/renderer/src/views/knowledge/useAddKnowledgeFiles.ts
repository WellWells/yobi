import { useCallback, useState } from 'react';
import { useFileDialog } from '@mantine/hooks';
import { knowledgeApi } from '../../api/electronApi';
import { useI18nStore } from '../../store/i18nStore';
import { isWebClient } from '../../utils/webClient';
import { importIntoKnowledgeBase, importPathsIntoKnowledgeBase } from './knowledgeImport';

export function useAddKnowledgeFiles(kbId: string, onAdded?: () => void): { pickFiles: () => void; adding: boolean } {
  const t = useI18nStore((s) => s.t);
  const [adding, setAdding] = useState(false);
  const add = useCallback(async (bringIn: Promise<boolean>) => {
    setAdding(true);
    try {
      if (await bringIn) onAdded?.();
    } finally {
      setAdding(false);
    }
  }, [onAdded]);
  const device = useFileDialog({
    multiple: true,
    resetOnOpen: true,
    onChange: (files) => { if (files?.length) void add(importIntoKnowledgeBase(kbId, Array.from(files), t)); },
  });
  const pickFiles = (): void => {
    if (isWebClient()) return device.open();
    void knowledgeApi.pickFiles().then((paths) => { if (paths.length > 0) void add(importPathsIntoKnowledgeBase(kbId, paths, t)); });
  };
  return { pickFiles, adding };
}
