import React, { useEffect, useState } from 'react';
import { Box, Text } from '@mantine/core';
import { Bot } from 'lucide-react';
import type { WritingAction } from '../../../../shared/writingTools';
import { useWritingToolsStore } from '../../store/writingToolsStore';
import { isComposingKey } from '../../utils/imeKeys';
import { Menu } from '../AppMenu';
import { ModelMenuItems } from './ModelMenuItems';
import { useProviderLabel } from './translate/useTurnTranslation';
import { WRITING_GROUPS, WritingRequestField } from './WritingToolsPanel';
import { ensureWritingModel } from './writingToolsActions';

interface WritingToolsSheetProps {
  opened: boolean;
  onRun: (action: WritingAction, instruction?: string) => void;
  onClose: () => void;
  t: (key: string) => string;
}

export const WritingToolsSheet: React.FC<WritingToolsSheetProps> = ({ opened, onRun, onClose, t }) => (
  <Menu opened={opened} onChange={(next) => { if (!next) onClose(); }}>
    <Menu.Dropdown title={t('chat.selection.rewrite')}><Rows onRun={onRun} t={t} /></Menu.Dropdown>
  </Menu>
);

const Rows: React.FC<Pick<WritingToolsSheetProps, 'onRun' | 't'>> = ({ onRun, t }) => {
  const modelUrl = useWritingToolsStore((s) => s.modelUrl);
  const chooseModel = useWritingToolsStore((s) => s.chooseModel);
  const providerLabel = useProviderLabel();
  const [instruction, setInstruction] = useState('');
  useEffect(() => { void ensureWritingModel(); }, []);
  const submit = (): void => {
    const typed = instruction.trim();
    if (typed) onRun('custom', typed);
  };
  return (
    <>
      {}
      <Box pb={4}>
        <WritingRequestField
          value={instruction}
          onChange={setInstruction}
          onSubmit={submit}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || isComposingKey(event.nativeEvent)) return;
            event.preventDefault();
            submit();
          }}
          t={t}
        />
      </Box>
      {WRITING_GROUPS.map((group) => (
        <React.Fragment key={group.id}>
          <Menu.Label>{t(`chat.writing.group.${group.id}`)}</Menu.Label>
          {group.rows.map(({ action, Icon }) => (
            <Menu.Item key={action} leftSection={<Icon />} closeMenuOnClick={false} onClick={() => onRun(action)}>
              {t(`chat.writing.action.${action}`)}
            </Menu.Item>
          ))}
        </React.Fragment>
      ))}
      {modelUrl && (
        <>
          <Menu.Divider />
          <Menu.Sub>
            <Menu.Sub.Target>
              <Menu.Sub.Item leftSection={<Bot />} rightSection={<Text inherit truncate maw="45vw">{providerLabel(modelUrl)}</Text>}>
                {t('chat.writing.modelLabel')}
              </Menu.Sub.Item>
            </Menu.Sub.Target>
            <Menu.Sub.Dropdown backAfterPick>
              <ModelMenuItems value={modelUrl} onChange={chooseModel} />
            </Menu.Sub.Dropdown>
          </Menu.Sub>
        </>
      )}
    </>
  );
};
