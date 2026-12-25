import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Text } from '@mantine/core';
import { Menu as MMenu } from '../../AppMenu';
import { Info, Search } from 'lucide-react';
import type { ConversationDoc } from '../../../../../shared/conversationDoc';
import { useHandheld } from '../../../hooks/useHandheld';
import { buildInputStyles } from '../../inputStyles';
import { menuDropdownOf, menuItemsOf, setMenuActive } from '../translate/menuSearchNav';
import { HeaderMenuActions } from './HeaderMenuActions';
import { HeaderMenuDisplay } from './HeaderMenuDisplay';
import { HeaderMenuInfo } from './HeaderMenuInfo';
import { headerActionSearchRows, headerDisplaySearchRows } from './headerMenuRows';
import { firstSearchMatch, planMenuSearch } from './headerMenuSearch';

export interface HeaderMenuDropdownProps {
  t: (key: string) => string;
  filePath: string;
  fileContent: string | null;
  conversation: ConversationDoc | null;
  captureBusy: boolean;
  onOpenCaptureDialog: () => void;
  onOpenShareDialog: () => void;
  onStartRewrite?: (url: string) => void;
  leadingAction?: { label: string; node: React.ReactNode };
  showLayout?: boolean;
  onOpenInfo?: () => void;
  onOpenHistory?: () => void;
  onSaveAsSkill?: () => void;
  translateMenu?: React.ReactNode;
  translateMenuLabel?: string;
  onClose: () => void;
}

const APP_INPUT = buildInputStyles();
const SEARCH_STYLES = { input: APP_INPUT.input, section: APP_INPUT.section } as const;

export const HeaderMenuDropdown: React.FC<HeaderMenuDropdownProps> = ({
  t, filePath, fileContent, conversation, captureBusy, onOpenCaptureDialog, onOpenShareDialog,
  onStartRewrite, leadingAction, showLayout: layoutWanted, onOpenInfo, onOpenHistory, onSaveAsSkill, translateMenu, translateMenuLabel, onClose,
}) => {
  const handheld = useHandheld();
  const [query, setQuery] = useState('');
  const showLayout = (layoutWanted ?? true) && Boolean(fileContent);

  const plan = useMemo(() => planMenuSearch(query, [
    ...headerActionSearchRows({
      t,
      fileContent,
      conversation,
      hasHistory: Boolean(onOpenHistory),
      hasSaveAsSkill: Boolean(onSaveAsSkill),
      ...(translateMenu ? { translateMenuLabel: translateMenuLabel ?? '' } : {}),
      canReask: Boolean(onStartRewrite),
      ...(leadingAction ? { leadingLabel: leadingAction.label } : {}),
    }),
    ...headerDisplaySearchRows(t, showLayout),
  ]), [query, t, fileContent, conversation, onOpenHistory, onSaveAsSkill, translateMenu, translateMenuLabel, onStartRewrite, leadingAction, showLayout]);
  const show = (id: string): boolean => plan.visible.has(id);

  const drawActions = !plan.searching || plan.actions;
  const drawDisplay = !plan.searching || plan.display;

  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!plan.searching) return;
    const dropdown = menuDropdownOf(searchRef.current);
    setMenuActive(dropdown, firstSearchMatch(menuItemsOf(dropdown)));
  }, [plan]);

  if (handheld) {
    return (
      <>
        <HeaderMenuActions
          t={t}
          filePath={filePath}
          fileContent={fileContent}
          conversation={conversation}
          captureBusy={captureBusy}
          onOpenCaptureDialog={onOpenCaptureDialog}
          onOpenShareDialog={onOpenShareDialog}
          onStartRewrite={onStartRewrite}
          leadingAction={leadingAction?.node}
          onOpenHistory={onOpenHistory}
          onSaveAsSkill={onSaveAsSkill}
          translateMenu={translateMenu}
          searching={false}
          show={show}
          onClose={onClose}
        />
        {onOpenInfo && conversation && conversation.turns.length > 0 && (
          <MMenu.Item leftSection={<Info size={14} />} data-header-info onClick={() => { onOpenInfo(); onClose(); }}>
            {t('chat.info.title')}
          </MMenu.Item>
        )}
      </>
    );
  }

  return (
    <>
      <MMenu.Search
        ref={searchRef}
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
        placeholder={t('header.menu.search')}
        aria-label={t('header.menu.search')}
        leftSection={<Search size={14} />}
        styles={SEARCH_STYLES}
      />

      {drawActions && (
        <HeaderMenuActions
          t={t}
          filePath={filePath}
          fileContent={fileContent}
          conversation={conversation}
          captureBusy={captureBusy}
          onOpenCaptureDialog={onOpenCaptureDialog}
          onOpenShareDialog={onOpenShareDialog}
          onStartRewrite={onStartRewrite}
          leadingAction={leadingAction?.node}
          onOpenHistory={onOpenHistory}
          onSaveAsSkill={onSaveAsSkill}
          translateMenu={translateMenu}
          searching={plan.searching}
          show={show}
          onClose={onClose}
        />
      )}
      {drawActions && drawDisplay && <MMenu.Divider />}
      {drawDisplay && (
        <HeaderMenuDisplay t={t} showLayout={showLayout} searching={plan.searching} show={show} onClose={onClose} />
      )}

      {plan.empty && (
        <Text px={12} py={8} fz="var(--font-size-md)" c="var(--text-muted)">{t('header.menu.search.noMatch')}</Text>
      )}

      {}
      {!plan.searching && onOpenInfo && conversation && conversation.turns.length > 0 && (
        <>
          <MMenu.Divider />
          <HeaderMenuInfo
            t={t}
            conversation={conversation}
            content={fileContent ?? ''}
            filePath={filePath}
            onOpenInfo={onOpenInfo}
            onClose={onClose}
          />
        </>
      )}
    </>
  );
};
