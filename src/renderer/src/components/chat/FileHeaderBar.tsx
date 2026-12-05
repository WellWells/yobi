import React, { useState } from 'react';
import { Box, Group } from '@mantine/core';
import type { ConversationDoc } from '../../../../shared/conversationDoc';
import { SkillEditorModal } from '../../views/settings/sections/skills/SkillEditorModal';
import type { SkillEditTarget } from '../../views/settings/sections/skills/SkillEditorModal';
import { ChatHeaderRow } from './ChatHeaderRow';
import { HeaderMenuDropdown } from './headerMenu/HeaderMenuDropdown';
import { HeaderMoreMenu } from './headerMenu/HeaderMoreMenu';

interface FileHeaderBarProps {
  filePath: string;
  fileContent: string | null;
  conversation: ConversationDoc | null;
  viewMenuRef: React.RefObject<HTMLDivElement | null>;
  viewMenuOpen: boolean;
  onToggleViewMenu: () => void;
  onCloseViewMenu: () => void;
  t: (key: string) => string;
  onOpenCaptureDialog: () => void;
  onOpenShareDialog: () => void;
  captureBusy: boolean;
  onStartRewrite: (url: string) => void;
  onOpenInfo?: () => void;
  onOpenHistory?: () => void;
  translateMenu?: React.ReactNode;
  translateMenuLabel?: string;
}

export const FileHeaderBar: React.FC<FileHeaderBarProps> = ({
  filePath,
  fileContent,
  conversation,
  viewMenuRef,
  viewMenuOpen,
  onToggleViewMenu,
  onCloseViewMenu,
  t,
  onOpenCaptureDialog,
  onOpenShareDialog,
  captureBusy,
  onStartRewrite,
  onOpenInfo,
  onOpenHistory,
  translateMenu,
  translateMenuLabel,
}) => {
  const [skillTarget, setSkillTarget] = useState<SkillEditTarget | null>(null);
  const canSaveAsSkill = (conversation?.turns.length ?? 0) > 0;
  return (
  <ChatHeaderRow>
    <Group gap={6} wrap="nowrap" ml="auto" style={{ flexShrink: 0 }}>
      <Box ref={viewMenuRef} pos="relative">
        <HeaderMoreMenu opened={viewMenuOpen} onToggle={onToggleViewMenu} onClose={onCloseViewMenu} t={t}>
          {}
          <HeaderMenuDropdown
            t={t}
            filePath={filePath}
            fileContent={fileContent}
            conversation={conversation}
            captureBusy={captureBusy}
            onOpenCaptureDialog={onOpenCaptureDialog}
            onOpenShareDialog={onOpenShareDialog}
            onStartRewrite={onStartRewrite}
            onOpenInfo={onOpenInfo}
            onOpenHistory={onOpenHistory}
            {...(canSaveAsSkill ? { onSaveAsSkill: () => setSkillTarget({ kind: 'conversation', path: filePath }) } : {})}
            translateMenu={translateMenu}
            translateMenuLabel={translateMenuLabel}
            onClose={onCloseViewMenu}
          />
        </HeaderMoreMenu>
      </Box>
    </Group>
    <SkillEditorModal target={skillTarget} onClose={() => setSkillTarget(null)} t={t} />
  </ChatHeaderRow>
  );
};
