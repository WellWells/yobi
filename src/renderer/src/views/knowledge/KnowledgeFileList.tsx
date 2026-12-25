import React, { useMemo, useRef } from 'react';
import { Box, Text } from '@mantine/core';
import { Circle, CircleCheck, FileSpreadsheet, FileText, Image, Presentation } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { MenuAnchor } from '../../components/ContextMenuPortal';
import { formatByteSize } from '../../utils/byteSize';
import { isComposingKey } from '../../utils/imeKeys';
import { measureElementKeepLast, observeRectKeepLast } from '../../utils/virtualKeepLast';
import type { KnowledgeFile } from '../../../../shared/knowledgeStatus';
import { fileTypeOf } from './knowledgeColumns';
import { knowledgeSummaryStatus, splitKnowledgePath } from './knowledgeFileRows';
import type { KnowledgeRowAnalysis } from './knowledgeFileRows';
import styles from './KnowledgeFileList.module.css';

const ROW_ESTIMATE = 88;
const ICON = 20;

const TYPE_ICON: Record<string, LucideIcon> = {
  XLSX: FileSpreadsheet, XLS: FileSpreadsheet, CSV: FileSpreadsheet, TSV: FileSpreadsheet,
  PPTX: Presentation, PPT: Presentation,
  PNG: Image, JPG: Image, JPEG: Image, BMP: Image, TIF: Image, TIFF: Image,
};

interface RowState { key: string; color?: string }

export function fileRowState(file: KnowledgeFile, analysis: KnowledgeRowAnalysis | undefined): RowState | null {
  const summary = knowledgeSummaryStatus(file, analysis);
  if (summary === 'failed') return { key: 'kb.page.summary.failed', color: 'var(--error-text)' };
  if (summary === 'running' || summary === 'queued') return { key: `kb.page.summary.${summary}` };
  if (file.read === 'pending') return { key: 'kb.page.reading' };
  if (file.read === 'none') return { key: 'kb.list.noText', color: 'var(--warning-text)' };
  return summary === 'stale' ? { key: 'kb.list.stale', color: 'var(--warning-text)' } : null;
}

export function fileDetailLine(file: KnowledgeFile, date: Intl.DateTimeFormat, byCreated = false): string {
  const at = byCreated ? file.created : file.mtime;
  return [at > 0 ? date.format(at) : '', formatByteSize(file.size), splitKnowledgePath(file.path).folder].filter(Boolean).join(' · ');
}

export interface KnowledgeFileListProps {
  files: readonly KnowledgeFile[];
  analysis: Readonly<Record<string, KnowledgeRowAnalysis>>;
  picked: ReadonlySet<string> | null;
  byCreated: boolean;
  onPress: (rel: string) => void;
  onMenu: (rel: string, at: MenuAnchor) => void;
  label: string;
  locale: string;
  t: (key: string) => string;
}

export const KnowledgeFileList: React.FC<KnowledgeFileListProps> = ({ files, analysis, picked, byCreated, onPress, onMenu, label, locale, t }) => {
  const box = useRef<HTMLDivElement>(null);
  const rows = useVirtualizer({
    count: files.length,
    getScrollElement: () => box.current,
    estimateSize: () => ROW_ESTIMATE,
    overscan: 8,
    getItemKey: (index) => files[index]?.path ?? index,
    observeElementRect: observeRectKeepLast,
    measureElement: measureElementKeepLast,
  });
  const date = useMemo(() => new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'numeric', day: 'numeric' }), [locale]);
  const items = rows.getVirtualItems();
  return (
    <Box ref={box} data-kb-files className={styles.list}>
      <Box role="grid" aria-label={label} aria-rowcount={files.length} aria-multiselectable={picked ? true : undefined} pos="relative" h={rows.getTotalSize()}>
        {items.map((item) => {
          const file = files[item.index];
          if (!file) return null;
          const on = picked?.has(file.path) ?? false;
          const state = fileRowState(file, analysis[file.path]);
          const Mark = picked ? (on ? CircleCheck : Circle) : TYPE_ICON[fileTypeOf(file.path)] ?? FileText;
          return (
            <Box
              key={file.path}
              ref={rows.measureElement}
              data-index={item.index}
              role="row"
              aria-rowindex={item.index + 1}
              aria-selected={picked ? on : undefined}
              tabIndex={0}
              className={styles.row}
              style={{ position: 'absolute', insetInline: 0, top: 0, transform: `translateY(${item.start}px)` }}
              onClick={() => onPress(file.path)}
              onKeyDown={(event) => {
                if (isComposingKey(event.nativeEvent) || (event.key !== 'Enter' && event.key !== ' ')) return;
                event.preventDefault();
                onPress(file.path);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                onMenu(file.path, { x: event.clientX, y: event.clientY });
              }}
            >
              <Box className={styles.mark} data-on={on} aria-hidden><Mark size={ICON} /></Box>
              <Box role="gridcell" flex={1} miw={0}>
                <Text className={styles.name}>{splitKnowledgePath(file.path).name}</Text>
                <Text className={`${styles.detail} tabular-nums`}>
                  {fileDetailLine(file, date, byCreated)}
                  {state && <Text component="span" inherit c={state.color}>{` · ${t(state.key)}`}</Text>}
                </Text>
              </Box>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
};
