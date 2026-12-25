import React from 'react';
import { Box, Group, Loader, ScrollArea, Text, Tooltip } from '@mantine/core';
import { Menu } from '../../AppMenu';
import { Check, ChevronDown, Copy, Quote, TriangleExclamationPoint } from 'lucide-react';
import { languageDisplayName, type TranslateLanguage } from '../../../../../shared/translateLanguages';
import { useCopyFeedback } from '../../../hooks/useCopyFeedback';
import { useI18nStore } from '../../../store/i18nStore';
import { READING_TEXT_STYLE } from '../../../styles/readingText';
import { AppButton } from '../../AppButton';
import { MessageMarkdown } from '../MessageMarkdown';
import { LanguageMenuItems } from './LanguageMenuItems';
import type { SelectionTranslation } from './useSelectionTranslate';
import { MICROSOFT_TRANSLATOR } from '../../../../../shared/lyricsTranslation';
import { useProviderLabel } from './useTurnTranslation';
import { fillTemplate } from '../../../../../shared/fillTemplate';

export const SELECTION_TRANSLATE_HEIGHT = 460;

interface SelectionTranslatePanelProps {
  state: SelectionTranslation;
  onRetarget: (to: TranslateLanguage) => void;
  onQuote?: (text: string) => void;
  t: (key: string) => string;
}

export const SelectionTranslatePanel: React.FC<SelectionTranslatePanelProps> = ({ state, onRetarget, onQuote, t }) => {
  const locale = useI18nStore((s) => s.locale);
  const translatedBy = useProviderLabel()(state.providerUrl);
  const { copied, copy } = useCopyFeedback();
  const busy = state.status !== 'done' && state.status !== 'error';

  return (
    <Box w={560} maw="100%" px={12} py={10} style={{ display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0, flex: '1 1 auto' }}>
      <Group justify="space-between" wrap="nowrap" gap={8}>
        <Menu position="bottom-start" withinPortal shadow="md" withInitialFocusPlaceholder={false}>
          <Menu.Target>
            <AppButton variant="subtle" size="compact-sm" c="var(--text-primary)" rightSection={<ChevronDown size={12} />}>
              {fillTemplate(t('chat.translate.into'), { language: languageDisplayName(state.to, locale) })}
            </AppButton>
          </Menu.Target>
          <Menu.Dropdown miw={200}>
            <LanguageMenuItems microsoft={state.providerUrl === MICROSOFT_TRANSLATOR} defaultTag={state.to} onPick={onRetarget} t={t} />
          </Menu.Dropdown>
        </Menu>
        {translatedBy && (
          <Tooltip label={state.providerUrl === MICROSOFT_TRANSLATOR ? t('flow.skill.translate.hint') : t('chat.translate.providerHint')} position="bottom" multiline maw={280}>
            <Text component="div" fz="var(--font-size-xs)" c="var(--text-muted)" style={{ flexShrink: 0 }}>
              {translatedBy}
            </Text>
          </Tooltip>
        )}
      </Group>

      {busy && (
        <Group gap={8} wrap="nowrap">
          <Loader size={14} />
          <Text component="div" fz="var(--font-size-sm)" c="var(--text-secondary)">{t(`chat.translate.${state.status}`)}</Text>
        </Group>
      )}

      {state.status === 'error' && (
        <Group gap={8} wrap="nowrap" align="flex-start">
          <Box c="var(--error-text)" style={{ lineHeight: 0, paddingTop: 2 }}><TriangleExclamationPoint size={14} /></Box>
          <Text component="div" fz="var(--font-size-sm)" c="var(--error-text)">{state.error}</Text>
        </Group>
      )}

      {state.status === 'done' && (
        <>
          {state.unmatched && (
            <Text component="div" fz="var(--font-size-sm)" c="var(--text-secondary)">{t('chat.translate.unmatched')}</Text>
          )}
          <ScrollArea.Autosize mah={360} type="auto" style={{ flex: '1 1 auto', minHeight: 0 }}>
            <Box className="md-content" style={{ ...READING_TEXT_STYLE, color: 'var(--text-primary)' }}>
              {state.providerUrl === MICROSOFT_TRANSLATOR ? <Box style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{state.result}</Box> : <MessageMarkdown>{state.result}</MessageMarkdown>}
            </Box>
          </ScrollArea.Autosize>
          <Group gap={6}>
            <AppButton
              size="compact-sm"
              variant="default"
              leftSection={copied ? <Check size={14} /> : <Copy size={14} />}
              onClick={() => { void copy(state.result); }}
            >
              {copied ? t('chat.copied') : t('chat.rewrite.copy')}
            </AppButton>
            {onQuote && (
              <AppButton size="compact-sm" variant="subtle" leftSection={<Quote size={14} />} onClick={() => onQuote(state.result)}>
                {t('chat.rewrite.quote')}
              </AppButton>
            )}
          </Group>
        </>
      )}
    </Box>
  );
};
