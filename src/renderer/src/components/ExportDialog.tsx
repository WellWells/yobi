import React, { useMemo, useState } from 'react';
import { Button, Flex, Group, Tooltip } from '@mantine/core';
import type { MarkdownCaptureRequest } from '../../../shared/types';
import { Clipboard, Download, Image as ImageIcon, ImageDown, Save } from 'lucide-react';
import { ExportSettingsPanel } from './exportDialog/ExportSettingsPanel';
import type { ExportSettingsPanelProps } from './exportDialog/ExportSettingsPanel';
import { ExportPreviewPanel } from './exportDialog/ExportPreviewPanel';
import { AppButton } from './AppButton';
import { AppModal } from './AppModal';
import { useHandheld } from '../hooks/useHandheld';
import { Z_MODAL } from '../config/zLayers';
import { SheetHeader } from './SheetHeader';
import { captureBackgroundCss, paletteCardTheme } from '../../../shared/capturePalettes';
import type { CaptureDirection } from '../../../shared/capturePalettes';

interface ExportDialogProps extends Omit<ExportSettingsPanelProps, 'onHoverPalette'> {
  open: boolean;
  request: MarkdownCaptureRequest | null;
  busy: boolean;
  busyMode: 'copy' | 'save' | null;
  onCopy: () => void;
  onSave: () => void;
  onCancel: () => void;
}

export const ExportDialog: React.FC<ExportDialogProps> = ({
  open,
  request,
  busy,
  busyMode,
  onCopy,
  onSave,
  onCancel,
  ...settings
}) => {
  const handheld = useHandheld();
  const { palettes, backgroundStyle, direction, format, t } = settings;
  const [hoveredPalette, setHoveredPalette] = useState<string | null>(null);
  const previewRequest = useMemo(() => {
    if (!request) return null;
    const hovered = hoveredPalette ? palettes.find((p) => p.key === hoveredPalette) : undefined;
    if (!hovered) return request;
    return {
      ...request,
      options: {
        ...request.options,
        background: captureBackgroundCss(hovered.key, backgroundStyle, direction as CaptureDirection),
        cardTheme: paletteCardTheme(hovered.key),
      },
    };
  }, [request, hoveredPalette, palettes, backgroundStyle, direction]);

  const isPdf = format === 'pdf';
  const saveLabel = isPdf
    ? t('capture.savePdf')
    : t('capture.saveImage');

  return (
    <AppModal
      opened={open}
      onClose={onCancel}
      icon={<ImageDown size={16} />}
      title={t('capture.dialog.title')}
      sheetHeader={(header) => <SheetHeader ref={header} tall title={t('capture.dialog.title')} onClose={onCancel} />}
      size="xl"
      centered
      zIndex={Z_MODAL}
      styles={{
        content: {
          display: 'flex',
          flexDirection: 'column',
          maxHeight: 'min(680px, 85vh)',
        },
        body: {
          padding: 0,
          paddingTop: 0,
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
        },
      }}
    >

      {}
      <Flex flex={1} direction={handheld ? 'column-reverse' : 'row'} style={{ minHeight: 0, overflow: 'hidden' }}>
        <ExportSettingsPanel {...settings} onHoverPalette={setHoveredPalette} />

        <ExportPreviewPanel request={previewRequest} t={t} />
      </Flex>

      <Group
        justify="flex-end"
        gap={8}
        p="12px 16px"
        bg="var(--bg-secondary)"
        style={{ borderTop: '1px solid var(--border)', flexShrink: 0 }}
      >
        <Button variant="subtle" onClick={onCancel}>
          {t('dialog.cancel')}
        </Button>
        <Tooltip label={t('capture.copy.pdf.hint')} position="top" disabled={!isPdf} maw={300} multiline>
          <AppButton
            variant="outline"
            onClick={onCopy}
            disabled={busy}
            loading={busyMode === 'copy'}
            justify="center"
            leftSection={isPdf ? <Clipboard size={14} /> : <ImageIcon size={14} />}
          >
            {busyMode === 'copy' ? t('capture.copying') : t('capture.copy')}
          </AppButton>
        </Tooltip>
        <AppButton
          variant="filled"
          onClick={onSave}
          disabled={busy}
          loading={busyMode === 'save'}
          justify="center"
          leftSection={isPdf ? <Save size={14} /> : <Download size={14} />}
        >
          {busyMode === 'save' ? t('capture.exporting') : saveLabel}
        </AppButton>
      </Group>
    </AppModal>
  );
};
