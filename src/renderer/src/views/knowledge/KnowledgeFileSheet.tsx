import React, { useEffect, useMemo, useState } from 'react';
import { Box, Stack, Text } from '@mantine/core';
import { useElementSize } from '@mantine/hooks';
import { AppButton } from '../../components/AppButton';
import { BottomSheet } from '../../components/BottomSheet';
import type { KnowledgeFile } from '../../../../shared/knowledgeStatus';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { KnowledgeFileViews } from './KnowledgeFileDetail';
import type { KnowledgeFileViewsProps } from './KnowledgeFileDetail';
import { fileDetailLine } from './KnowledgeFileList';
import { fileTypeOf } from './knowledgeColumns';
import { splitKnowledgePath } from './knowledgeFileRows';

interface KnowledgeFileSheetBodyProps extends Omit<KnowledgeFileViewsProps, 'width' | 'handheld'> {
  onAsk?: (rel: string) => void;
  locale: string;
}

export const KnowledgeFileSheetBody: React.FC<KnowledgeFileSheetBodyProps> = ({ onAsk, locale, ...views }) => {
  const { file, t } = views;
  const { ref, width } = useElementSize();
  const date = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }), [locale]);
  return (
    <Stack gap="md">
      <Box>
        <SheetFileName rel={file.path} />
        <Text fz="var(--font-size-sm)" c="var(--text-muted)" mt={4} className="tabular-nums">{fileDetailLine(file, date)}</Text>
      </Box>
      {onAsk && <AppButton fullWidth size="md" radius="xl" onClick={() => onAsk(file.path)}>{t('kb.menu.askOne')}</AppButton>}
      <Box ref={ref}>
        <KnowledgeFileViews key={file.path} {...views} width={width} handheld />
      </Box>
    </Stack>
  );
};

export const SheetFileName: React.FC<{ rel: string }> = ({ rel }) => (
  <Text fw={600} fz="1.25rem" lh={1.3} style={{ overflowWrap: 'anywhere' }}>{splitKnowledgePath(rel).name}</Text>
);

export function sheetTitle(rel: string | undefined, t: (key: string) => string): string {
  const type = rel ? fileTypeOf(rel) : '';
  return type ? fillTemplate(t('kb.page.type'), { ext: type }) : t('kb.page.tab.preview');
}

interface KnowledgeFileSheetProps extends Omit<KnowledgeFileSheetBodyProps, 'file'> {
  file: KnowledgeFile | null;
  onClose: () => void;
}

export const KnowledgeFileSheet: React.FC<KnowledgeFileSheetProps> = ({ file, onClose, ...body }) => {
  const [last, setLast] = useState(file);
  useEffect(() => { if (file) setLast(file); }, [file]);
  const shown = file ?? last;
  return (
    <BottomSheet tall opened={file !== null} onClose={onClose} title={sheetTitle(shown?.path, body.t)}>
      {shown && <KnowledgeFileSheetBody {...body} file={shown} />}
    </BottomSheet>
  );
};
