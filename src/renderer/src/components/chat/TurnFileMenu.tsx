import React, { useCallback, useState } from 'react';
import { Portal } from '@mantine/core';
import { Menu } from '../AppMenu';
import { AppWindow, Download, ExternalLink, Files, FolderOpen, Link2 } from 'lucide-react';
import { turnFileOpens } from '../../../../shared/turnMedia';
import type { TurnFileAction } from '../../../../shared/types';
import { fileApi } from '../../api/electronApi';
import { showAppNotice } from '../../hooks/useUiNotifications';
import { useI18nStore } from '../../store/i18nStore';
import { hostPlatform } from '../../utils/hostPlatform';
import { isMac } from '../../utils/keyLabels';
import { isWebClient } from '../../utils/webClient';
import { ContextMenuPortal, useLastOpened } from '../ContextMenuPortal';
import { copyPathWithNotice } from '../sidebar/fileMenuActions';

type Translate = (key: string) => string;

interface TurnFileMenuState {
  x: number;
  y: number;
  file: string;
}

async function runTurnFileAction(action: TurnFileAction, file: string, t: Translate): Promise<boolean> {
  const done = await fileApi.turnFileAction(action, file);
  if (!done) showAppNotice({ message: t('chat.attachment.missing'), level: 'warning' });
  return done;
}

export function openTurnFile(file: string, t: Translate): void {
  if (turnFileOpens(file) || isWebClient()) void runTurnFileAction('open', file, t);
  else void fileApi.showInFolder(file);
}

const TurnFileMenu: React.FC<{ menu: TurnFileMenuState | null; onClose: () => void }> = ({ menu, onClose }) => {
  const t = useI18nStore((s) => s.t);
  const last = useLastOpened(menu);
  if (!last) return null;
  const { file } = last;
  const opens = turnFileOpens(file);
  const web = isWebClient();
  const run = (action: () => Promise<unknown>): void => {
    onClose();
    void action();
  };
  const copyFile = async (): Promise<void> => {
    if (!await runTurnFileAction('copy', file, t)) return;
    showAppNotice({ message: t('context.copied.file'), level: 'success' });
  };

  return (
    <Portal>
      <ContextMenuPortal position={menu} onClose={onClose} title={file.split(/[\\/]/).at(-1)}>
        {web ? (
          <Menu.Item leftSection={<Download size={13} />} onClick={() => run(() => runTurnFileAction('copy', file, t))}>
            {t('web.saveFile')}
          </Menu.Item>
        ) : (
          <Menu.Item leftSection={<FolderOpen size={13} />} onClick={() => run(() => fileApi.showInFolder(file))}>
            {t(isMac ? 'context.showInFolder.mac' : 'context.showInFolder')}
          </Menu.Item>
        )}
        {opens && !web && (
          <Menu.Item leftSection={<ExternalLink size={13} />} onClick={() => run(() => runTurnFileAction('open', file, t))}>
            {t('context.openDefault')}
          </Menu.Item>
        )}
        {opens && !web && hostPlatform === 'win32' && (
          <Menu.Item leftSection={<AppWindow size={13} />} onClick={() => run(() => runTurnFileAction('openWith', file, t))}>
            {t('context.openWith')}
          </Menu.Item>
        )}
        {!web && <Menu.Divider />}
        {opens && !web && (
          <Menu.Item leftSection={<Files size={13} />} onClick={() => run(copyFile)}>
            {t('context.copyFile')}
          </Menu.Item>
        )}
        {!web && (
          <Menu.Item leftSection={<Link2 size={13} />} onClick={() => run(() => copyPathWithNotice(file, t))}>
            {t('context.copyPath')}
          </Menu.Item>
        )}
      </ContextMenuPortal>
    </Portal>
  );
};

export function useTurnFileMenu(): {
  openMenu: (file: string, event: React.MouseEvent) => void;
  menu: React.ReactNode;
} {
  const [state, setState] = useState<TurnFileMenuState | null>(null);
  const close = useCallback(() => setState(null), []);
  const openMenu = useCallback((file: string, event: React.MouseEvent): void => {
    event.preventDefault();
    setState({ x: event.clientX, y: event.clientY, file });
  }, []);
  return { openMenu, menu: <TurnFileMenu menu={state} onClose={close} /> };
}
