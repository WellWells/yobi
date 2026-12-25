import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Box, Text } from '@mantine/core';
import { Menu } from '../../AppMenu';
import { Bot, Search } from 'lucide-react';
import {
  filterTranslateLanguages, languageDisplayName, translateMenuLanguages, type TranslateLanguage,
} from '../../../../../shared/translateLanguages';
import { useHandheld } from '../../../hooks/useHandheld';
import { useI18nStore } from '../../../store/i18nStore';
import { useTranslateStore } from '../../../store/translateStore';
import { useWritingToolsStore } from '../../../store/writingToolsStore';
import { AppTextInput } from '../../AppTextInput';
import { ModelMenuItems } from '../ModelMenuItems';
import { ensureWritingModel } from '../writingToolsActions';
import {
  clearMenuActive, isComposingKey, isMenuNavKey, isTypingKey, menuDropdownOf, menuItemsOf, moveMenuActive,
  OVER_SEARCH, pickMenuActive, setMenuActive, watchSubmenuKeyboardFocus,
} from './menuSearchNav';
import { useProviderLabel } from './useTurnTranslation';
import { fillTemplate } from '../../../../../shared/fillTemplate';

interface LanguageMenuItemsProps {
  microsoft?: boolean;
  defaultTag: TranslateLanguage;
  onPick: (tag: TranslateLanguage) => void;
  subPosition?: 'left-start' | 'right-start';
  searchFocus?: 'open' | 'keyboard';
  t: (key: string) => string;
}

const LIST_MAX_HEIGHT = 300;
const MODEL_DROPDOWN_STYLE = { maxHeight: 320, overflowY: 'auto' } as const;

export const LanguageMenuItems: React.FC<LanguageMenuItemsProps> = ({
  defaultTag, onPick, microsoft, subPosition = 'right-start', searchFocus = 'open', t,
}) => {
  const handheld = useHandheld();
  const locale = useI18nStore((s) => s.locale);
  const recent = useTranslateStore((s) => s.recent);
  const modelUrl = useWritingToolsStore((s) => s.modelUrl);
  const chooseModel = useWritingToolsStore((s) => s.chooseModel);
  const providerLabel = useProviderLabel();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const searching = query.trim() !== '';
  const { top, all } = useMemo(() => translateMenuLanguages(defaultTag, recent, locale), [defaultTag, recent, locale]);
  const matches = useMemo(() => (searching ? filterTranslateLanguages(query, locale) : []), [searching, query, locale]);

  useEffect(() => {
    void ensureWritingModel();
  }, []);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (searchFocus !== 'keyboard' || !input) return undefined;
    return watchSubmenuKeyboardFocus(input);
  }, [searchFocus]);

  useEffect(() => {
    const dropdown = menuDropdownOf(inputRef.current);
    if (searching && matches.length > 0) setMenuActive(dropdown, menuItemsOf(dropdown)[0] ?? null);
    else clearMenuActive(dropdown);
  }, [searching, matches]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (isComposingKey(event.nativeEvent)) return;
    const dropdown = menuDropdownOf(event.currentTarget);
    if (isMenuNavKey(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      moveMenuActive(dropdown, event.key);
      return;
    }
    if (event.key !== 'Enter') return;
    if (!pickMenuActive(dropdown)) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const redirectTyping = (event: React.KeyboardEvent): void => {
    if (event.target === inputRef.current || !isTypingKey(event)) return;
    event.stopPropagation();
    inputRef.current?.focus();
  };

  const item = (section: string) => (tag: TranslateLanguage): React.ReactNode => (
    <Menu.Item key={`${section}-${tag}`} onClick={() => onPick(tag)}>
      {languageDisplayName(tag, locale)}
    </Menu.Item>
  );

  const searchLabel = t('chat.translate.menu.search');

  const translator = microsoft ? <Menu.Label>{t('lyrics.translator')}</Menu.Label> : (
    <Menu.Sub position={subPosition}>
      <Menu.Sub.Target>
        <Menu.Sub.Item leftSection={<Bot size={14} />} {...(handheld ? OVER_SEARCH : {})}>
          <Text inherit truncate={!handheld} maw={handheld ? undefined : 220}>
            {fillTemplate(t('chat.translate.menu.model'), { model: providerLabel(modelUrl) || '…' })}
          </Text>
        </Menu.Sub.Item>
      </Menu.Sub.Target>
      <Menu.Sub.Dropdown style={MODEL_DROPDOWN_STYLE} backAfterPick>
        <ModelMenuItems value={modelUrl} onChange={chooseModel} />
      </Menu.Sub.Dropdown>
    </Menu.Sub>
  );

  return (
    <>
      {}
      {handheld && <>{translator}<Menu.Divider /></>}
      <Box p={handheld ? 0 : 4} pb={handheld ? 10 : 2}>
        <AppTextInput
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={handleKeyDown}
          placeholder={searchLabel}
          aria-label={searchLabel}
          leftSection={<Search size={14} />}
          data-autofocus={(searchFocus === 'open' && !handheld) || undefined}
          data-mantine-stop-propagation
        />
      </Box>
      <Box
        mah={handheld ? undefined : LIST_MAX_HEIGHT}
        style={handheld ? undefined : { overflowY: 'auto' }}
        onKeyDown={redirectTyping}
        onMouseMove={(event) => clearMenuActive(menuDropdownOf(event.currentTarget))}
      >
        {searching ? (
          matches.length > 0 ? matches.map(item('match')) : (
            <Text px="sm" py={6} fz="var(--font-size-sm)" c="var(--text-muted)">{t('chat.translate.menu.noMatch')}</Text>
          )
        ) : (
          <>
            <Menu.Label>{t('chat.translate.menu.to')}</Menu.Label>
            {top.map(item('top'))}
            <Menu.Label>{t('chat.translate.menu.all')}</Menu.Label>
            {all.map(item('all'))}
          </>
        )}
      </Box>
      {!handheld && <><Menu.Divider />{translator}</>}
    </>
  );
};
