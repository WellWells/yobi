import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { AiNameSource } from '../../../../../shared/aiName';
import { plainNotionTitle } from '../../../../../shared/notion/notionDisplay';
import type { OutputFile } from '../../../../../shared/types';
import { fileApi } from '../../../api/electronApi';
import { rereadConversation } from '../../../hooks/openConversationFile';
import type { HeaderTitleEditProps } from '../HeaderTitleField';
import { headerTitleFor } from './headerMenuModel';
import { useHeaderTitleEdit } from './useHeaderTitleEdit';

interface OpenFileTitleOptions {
  selectedFile: OutputFile | null;
  fileContent: string | null;
  isDocument: boolean;
}

export function useOpenFileTitle({ selectedFile, fileContent, isDocument }: OpenFileTitleOptions): HeaderTitleEditProps {
  const headerInputRef = useRef<HTMLInputElement>(null);

  const headerTitle = selectedFile
    ? (selectedFile.notion ? plainNotionTitle(headerTitleFor(fileContent, selectedFile)) : headerTitleFor(fileContent, selectedFile))
    : '';

  const writeHeaderTitle = useCallback(async (path: string, title: string): Promise<void> => {
    if (!await fileApi.updateH1(path, title)) return;
    await rereadConversation(path);
  }, []);

  const headerEdit = useHeaderTitleEdit({
    path: selectedFile?.path ?? null,
    title: headerTitle,
    writeTitle: writeHeaderTitle,
  });

  useEffect(() => {
    if (headerEdit.editing) {
      window.requestAnimationFrame(() => headerInputRef.current?.select());
    }
  }, [headerEdit.editing]);

  const titlePath = selectedFile?.path ?? null;
  const titleAiSource = useMemo((): AiNameSource | null => (
    titlePath ? { kind: isDocument ? 'document' : 'conversation', path: titlePath } : null
  ), [titlePath, isDocument]);

  return useMemo((): HeaderTitleEditProps => ({
    title: headerTitle,
    titleEditing: headerEdit.editing,
    titleEditValue: headerEdit.value,
    setTitleEditValue: headerEdit.setValue,
    onCommitTitleEdit: headerEdit.commit,
    onCancelTitleEdit: headerEdit.cancel,
    onStartTitleEdit: headerEdit.start,
    titleInputRef: headerInputRef,
    aiSource: titleAiSource,
  }), [headerTitle, headerEdit.editing, headerEdit.value, headerEdit.setValue, headerEdit.commit, headerEdit.cancel, headerEdit.start, titleAiSource]);
}
