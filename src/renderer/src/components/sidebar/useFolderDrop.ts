import { useCallback, useMemo, useState } from 'react';
import type React from 'react';
import { folderKey } from '../../../../shared/conversationFolders';
import type { OutputFile } from '../../../../shared/types';
import { clearInternalFileDrag, internalDragPaths, isInternalFileDrag } from '../../utils/internalFileDrag';
import type { SidebarRow } from '../../utils/timeGroups';
import { dropTargetForRow, pathsToMove } from './folderActions';

interface FolderDropDeps {
  files: readonly OutputFile[];
  moveTo: (paths: readonly string[], folder: string) => Promise<void>;
}

function draggedFiles(files: readonly OutputFile[]): OutputFile[] {
  const wanted = new Set(internalDragPaths());
  return files.filter((file) => wanted.has(file.path));
}

export function useFolderDrop({ files, moveTo }: FolderDropDeps) {
  const [overFolder, setOverFolder] = useState<string | null>(null);

  const accept = useCallback((target: string | null): string[] | null => {
    if (target === null || !isInternalFileDrag()) return null;
    const paths = pathsToMove(draggedFiles(files), target);
    return paths.length > 0 ? paths : null;
  }, [files]);

  const over = useCallback((e: React.DragEvent, target: string | null, folderRow: boolean): void => {
    if (!accept(target)) {
      if (isInternalFileDrag()) setOverFolder(null);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    const next = folderRow && target ? folderKey(target) : null;
    setOverFolder((current) => (current === next ? current : next));
  }, [accept]);

  const drop = useCallback((e: React.DragEvent, target: string | null): void => {
    const paths = accept(target);
    setOverFolder(null);
    if (!paths || target === null) return;
    e.preventDefault();
    e.stopPropagation();
    clearInternalFileDrag();
    void moveTo(paths, target);
  }, [accept, moveTo]);

  const leaveList = useCallback((e: React.DragEvent): void => {
    const next = e.relatedTarget;
    if (next instanceof Node && e.currentTarget.contains(next)) return;
    setOverFolder(null);
  }, []);

  const rowDropProps = useCallback((row: SidebarRow | undefined) => {
    const target = dropTargetForRow(row);
    const folderRow = row?.kind === 'folder' || (row?.kind === 'file' && Boolean(row.inFolder));
    return {
      onDragOver: (e: React.DragEvent) => {
        if (isInternalFileDrag()) e.stopPropagation();
        over(e, target, folderRow);
      },
      onDrop: (e: React.DragEvent) => drop(e, target),
    };
  }, [over, drop]);

  const listDropProps = useMemo(() => ({
    onDragOver: (e: React.DragEvent) => over(e, '', false),
    onDrop: (e: React.DragEvent) => drop(e, ''),
    onDragLeave: leaveList,
  }), [over, drop, leaveList]);

  return { overFolder, rowDropProps, listDropProps };
}
