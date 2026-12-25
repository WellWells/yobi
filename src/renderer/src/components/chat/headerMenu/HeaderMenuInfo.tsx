import React, { useMemo } from 'react';
import { Group, HoverCard, Stack, Text } from '@mantine/core';
import { Menu as MMenu } from '../../AppMenu';
import type { ConversationDoc } from '../../../../../shared/conversationDoc';
import { useI18nStore } from '../../../store/i18nStore';
import { summarizeConversation } from '../../../utils/conversationInfo';
import { conversationWordCount } from './headerMenuModel';
import { infoCardRows, infoMenuLines, valueSegments } from './infoAreaModel';

export interface HeaderMenuInfoProps {
  t: (key: string) => string;
  conversation: ConversationDoc;
  content: string;
  filePath: string;
  onOpenInfo: () => void;
  onClose: () => void;
}

const NUMERIC = { fontVariantNumeric: 'tabular-nums' } as const;
const NO_WRAP = { whiteSpace: 'nowrap', flexShrink: 0 } as const;
const CARD_OPEN_DELAY_MS = 400;
const HOVER_ONLY = { hover: true, focus: false, touch: false } as const;
const CARD_WIDTH = 300;

export const HeaderMenuInfo: React.FC<HeaderMenuInfoProps> = ({ t, conversation, content, filePath, onOpenInfo, onClose }) => {
  const locale = useI18nStore((s) => s.locale);
  const info = useMemo(() => summarizeConversation(conversation, content), [conversation, content]);
  const words = useMemo(() => conversationWordCount(conversation.turns), [conversation.turns]);
  const lines = infoMenuLines(info, words, t, locale);
  const rows = infoCardRows(info, filePath, t, locale);

  return (
    <HoverCard
      position="left-end"
      offset={10}
      openDelay={CARD_OPEN_DELAY_MS}
      events={HOVER_ONLY}
      withinPortal={false}
      withRoles={false}
      width={CARD_WIDTH}
      shadow="md"
    >
      <HoverCard.Target>
        <MMenu.Item
          data-header-info
          onClick={() => {
            onOpenInfo();
            onClose();
          }}
        >
          <Stack gap={2} fz="var(--font-size-sm)" c="var(--text-muted)" style={NUMERIC}>
            <Text inherit>{lines.stats}</Text>
            {lines.lastReply && <Text inherit>{lines.lastReply}</Text>}
          </Stack>
        </MMenu.Item>
      </HoverCard.Target>
      <HoverCard.Dropdown p={12}>
        <Stack gap={8}>
          {rows.map((row) => (
            <Stack key={row.key} gap={2}>
              <Group justify="space-between" align="flex-start" gap={12} wrap="nowrap">
                <Text fz="var(--font-size-sm)" c="var(--text-muted)" style={NO_WRAP}>{row.label}</Text>
                <Stack gap={0} align="flex-end" style={{ minWidth: 0 }}>
                  {row.values.map((value) => (
                    <Text key={value} fz="var(--font-size-sm)" c="var(--text-primary)" ta="right" style={NUMERIC}>
                      {valueSegments(value).map((part, index) => (
                        <React.Fragment key={index}>
                          {index > 0 && ' '}
                          <Text span inherit style={NO_WRAP}>{part}</Text>
                        </React.Fragment>
                      ))}
                    </Text>
                  ))}
                </Stack>
              </Group>
              {}
              {row.detail && (
                <Text fz="var(--font-size-xs)" c="var(--text-muted)" ff="var(--font-mono)" truncate="end" title={filePath}>
                  {row.detail}
                </Text>
              )}
            </Stack>
          ))}
          <Text fz="var(--font-size-xs)" c="var(--text-muted)">{t('header.menu.info.openHint')}</Text>
        </Stack>
      </HoverCard.Dropdown>
    </HoverCard>
  );
};
