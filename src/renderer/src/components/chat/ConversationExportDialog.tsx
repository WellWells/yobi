import React from 'react';
import type { AiNameSource } from '../../../../shared/aiName';
import { CAPTURE_PALETTES, type CaptureDirection, type useCaptureExport } from '../../hooks/useCaptureExport';
import { ExportDialog } from '../ExportDialog';

interface ConversationExportDialogProps {
  captureExport: ReturnType<typeof useCaptureExport>;
  fileNameAi: AiNameSource | null;
  t: (key: string) => string;
}

export const ConversationExportDialog: React.FC<ConversationExportDialogProps> = ({ captureExport, fileNameAi, t }) => (
  <ExportDialog
    open={captureExport.captureDialogOpen}
    palettes={CAPTURE_PALETTES}
    selectedPalette={captureExport.capturePaletteKey}
    setSelectedPalette={captureExport.setCapturePaletteKey}
    backgroundStyle={captureExport.captureBackgroundStyle}
    setBackgroundStyle={captureExport.setCaptureBackgroundStyle}
    direction={captureExport.captureDirection}
    setDirection={(value) => captureExport.setCaptureDirection(value as CaptureDirection)}
    showPrompt={captureExport.captureShowPrompt}
    setShowPrompt={captureExport.setCaptureShowPrompt}
    showProvider={captureExport.captureShowProvider}
    setShowProvider={captureExport.setCaptureShowProvider}
    showTimestamp={captureExport.captureShowTimestamp}
    setShowTimestamp={captureExport.setCaptureShowTimestamp}
    showTokens={captureExport.captureShowTokens}
    setShowTokens={captureExport.setCaptureShowTokens}
    title={captureExport.captureTitle}
    setTitle={captureExport.setCaptureTitle}
    fileName={captureExport.captureFileName}
    setFileName={captureExport.setCaptureFileName}
    fileNameAi={fileNameAi}
    format={captureExport.captureFormat}
    imageCompression={captureExport.imageCompression}
    setImageCompression={captureExport.setImageCompression}
    setFormat={captureExport.setCaptureFormat}
    cardLayout={captureExport.captureCardLayout}
    setCardLayout={captureExport.setCaptureCardLayout}
    range={captureExport.captureRange}
    setRange={captureExport.setCaptureRange}
    turnCount={captureExport.captureTurnCount}
    width={captureExport.captureWidth}
    setWidth={captureExport.setCaptureWidth}
    margin={captureExport.captureMargin}
    setMargin={captureExport.setCaptureMargin}
    cardOpacity={captureExport.captureCardOpacity}
    setCardOpacity={captureExport.setCaptureCardOpacity}
    hiDpi={captureExport.captureHiDpi}
    setHiDpi={captureExport.setCaptureHiDpi}
    zip={captureExport.captureZip}
    setZip={captureExport.setCaptureZip}
    request={captureExport.captureRequest}
    t={t}
    busy={captureExport.captureBusy}
    busyMode={captureExport.captureBusyMode}
    onCopy={() => { void captureExport.handleCaptureImage('copy'); }}
    onSave={() => { void captureExport.handleCaptureImage('save'); }}
    onCancel={() => captureExport.setCaptureDialogOpen(false)}
  />
);
