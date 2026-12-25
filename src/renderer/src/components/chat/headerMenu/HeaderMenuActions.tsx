import React from 'react';
import { Stack, Text } from '@mantine/core';
import { Menu as MMenu } from '../../AppMenu';
import {
  Copy, FileCode, FileImage, FolderOpen, Globe, Link2, Puzzle, RefreshCw, RotateCcwClock, Share2, Upload,
  type LucideIcon,
} from 'lucide-react';
import type { ConversationDoc } from '../../../../../shared/conversationDoc';
import { conversationPlainMarkdown } from '../../../../../shared/conversationPlain';
import { canVersionConversation } from '../../../../../shared/conversationHistory';
import { fileApi } from '../../../api/electronApi';
import { copyToClipboard } from '../../../hooks/useCopyFeedback';
import { useHandheld } from '../../../hooks/useHandheld';
import { showAppNotice } from '../../../hooks/useUiNotifications';
import { exportConversationMarkdown } from '../../../utils/conversationMarkdownExport';
import { isMac } from '../../../utils/keyLabels';
import { isWebClient } from '../../../utils/webClient';
import { ModelMenuItems } from '../ModelMenuItems';
import { SUB_POSITION, threadLink } from './headerMenuModel';
import { searchRowLabel } from './headerMenuSearch';
import { fillTemplate } from '../../../../../shared/fillTemplate';

const SUB_DROPDOWN_STYLE = { maxHeight: 320, overflowY: 'auto' } as const;

type Translate = (key: string) => string;

export interface HeaderMenuActionsProps {
  t: Translate;
  filePath: string;
  fileContent: string | null;
  conversation: ConversationDoc | null;
  captureBusy: boolean;
  onOpenCaptureDialog: () => void;
  onOpenShareDialog: () => void;
  onStartRewrite?: (url: string) => void;
  leadingAction?: React.ReactNode;
  onOpenHistory?: () => void;
  onSaveAsSkill?: () => void;
  translateMenu?: React.ReactNode;
  translateMenuLabel?: string;
  searching: boolean;
  show: (id: string) => boolean;
  onClose: () => void;
}

const DISABLED_FADE = 0.6;

const DisabledReasonItem: React.FC<{ icon: LucideIcon; label: string; reason: string }> = ({ icon: Icon, label, reason }) => (
  <MMenu.Item leftSection={<Icon size={14} opacity={DISABLED_FADE} />} disabled style={{ opacity: 1 }}>
    <Stack gap={2}>
      <Text inherit opacity={DISABLED_FADE}>{label}</Text>
      <Text fz="var(--font-size-sm)" c="var(--text-muted)" style={{ whiteSpace: 'normal' }}>{reason}</Text>
    </Stack>
  </MMenu.Item>
);

export const HeaderMenuActions: React.FC<HeaderMenuActionsProps> = ({
  t, filePath, fileContent, conversation, captureBusy,
  onOpenCaptureDialog, onOpenShareDialog, onStartRewrite, leadingAction, onOpenHistory, onSaveAsSkill, translateMenu, searching, show, onClose,
}) => {
  const handheld = useHandheld();
  const hasContent = Boolean(fileContent);
  const link = threadLink(conversation);

  const copy = (text: string, noticeKey: string): void => {
    onClose();
    void copyToClipboard(text).then((ok) => {
      if (ok) showAppNotice({ message: t(noticeKey), level: 'success' });
    });
  };

  const exportMarkdown = (): void => {
    onClose();
    void exportConversationMarkdown(filePath, t);
  };

  const exportItems: Array<{ id: string; icon: LucideIcon; labelKey: string; run: () => void }> = [
    { id: 'export.card', icon: FileImage, labelKey: 'header.menu.export.card', run: () => { onOpenCaptureDialog(); onClose(); } },
    { id: 'export.markdown', icon: FileCode, labelKey: 'header.menu.export.markdown', run: exportMarkdown },
    { id: 'export.share', icon: Share2, labelKey: 'header.menu.export.share', run: () => { onOpenShareDialog(); onClose(); } },
  ];

  const renderExportItem = (item: (typeof exportItems)[number], label: string): React.ReactNode => (
    item.id === 'export.card' && captureBusy
      ? <DisabledReasonItem key={item.id} icon={item.icon} label={label} reason={t('capture.exporting')} />
      : <MMenu.Item key={item.id} leftSection={<item.icon size={14} />} onClick={item.run}>{label}</MMenu.Item>
  );

  const renderExport = (): React.ReactNode => {
    if (!hasContent) return null;
    if (searching) {
      return exportItems
        .filter((item) => show(item.id))
        .map((item) => renderExportItem(item, searchRowLabel([t('header.menu.export')], t(item.labelKey))));
    }
    return (
      <MMenu.Sub position={SUB_POSITION}>
        <MMenu.Sub.Target>
          <MMenu.Sub.Item leftSection={<Upload size={14} />}>{t('header.menu.export')}</MMenu.Sub.Item>
        </MMenu.Sub.Target>
        <MMenu.Sub.Dropdown>
          {exportItems.map((item) => renderExportItem(item, t(item.labelKey)))}
        </MMenu.Sub.Dropdown>
      </MMenu.Sub>
    );
  };

  return (
    <>
      {leadingAction && show('leading') && leadingAction}

      {}
      {hasContent && onStartRewrite && show('reask') && (
        <MMenu.Sub position={SUB_POSITION}>
          <MMenu.Sub.Target>
            <MMenu.Sub.Item leftSection={<RefreshCw size={14} />}>{t('header.menu.reask')}</MMenu.Sub.Item>
          </MMenu.Sub.Target>
          <MMenu.Sub.Dropdown style={SUB_DROPDOWN_STYLE}>
            <ModelMenuItems
              value=""
              onChange={(url) => {
                onStartRewrite(url);
                onClose();
              }}
            />
          </MMenu.Sub.Dropdown>
        </MMenu.Sub>
      )}

      {show('translate') && translateMenu}

      {handheld && <MMenu.Divider />}

      {}
      {!handheld && show('copyPath') && (
        <MMenu.Item leftSection={<Link2 size={14} />} onClick={() => copy(filePath, 'header.menu.copied.path')}>
          {t('header.menu.copyPath')}
        </MMenu.Item>
      )}

      {}
      {link.available && show('threadUrl') && (
        <MMenu.Item leftSection={<Globe size={14} />} onClick={() => copy(link.url, 'header.menu.copied.threadUrl')}>
          {fillTemplate(t('header.menu.copyThreadUrl'), { provider: link.provider })}
        </MMenu.Item>
      )}

      {hasContent && show('copyFull') && (
        <MMenu.Item
          leftSection={<Copy size={14} />}
          onClick={() => copy(
            conversationPlainMarkdown(fileContent ?? '', { unsupported: t('notion.block.unsupported') }),
            'header.menu.copied.full',
          )}
        >
          {t('header.copyFull')}
        </MMenu.Item>
      )}

      {renderExport()}

      {handheld && <MMenu.Divider />}

      {onSaveAsSkill && show('saveAsSkill') && (
        <MMenu.Item
          leftSection={<Puzzle size={14} />}
          onClick={() => {
            onSaveAsSkill();
            onClose();
          }}
        >
          {t('header.menu.saveAsSkill')}
        </MMenu.Item>
      )}

      {onOpenHistory && show('history') && (canVersionConversation(fileContent ?? '') ? (
        <MMenu.Item
          leftSection={<RotateCcwClock size={14} />}
          onClick={() => {
            onOpenHistory();
            onClose();
          }}
        >
          {t('header.menu.history')}
        </MMenu.Item>
      ) : (
        <DisabledReasonItem
          icon={RotateCcwClock}
          label={t('header.menu.history')}
          reason={t('header.menu.history.noneReason')}
        />
      ))}

      {show('showInFolder') && !isWebClient() && (
        <MMenu.Item
          leftSection={<FolderOpen size={14} />}
          onClick={() => {
            void fileApi.showInFolder(filePath);
            onClose();
          }}
        >
          {t(isMac ? 'header.showInFolder.mac' : 'header.showInFolder')}
        </MMenu.Item>
      )}
    </>
  );
};
