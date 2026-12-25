import React from 'react';
import { Menu } from '../../components/AppMenu';
import { Pencil, Play, Power, PowerOff, Square, Trash } from 'lucide-react';
import { ContextMenuPortal, useLastOpened } from '../../components/ContextMenuPortal';
import type { MenuAnchor } from '../../components/ContextMenuPortal';
import { DangerMenuItem } from '../../components/DangerMenuItem';
import { fillTemplate } from '../../../../shared/fillTemplate';
import type { FlowFolderRunState } from '../../../../shared/flowFolderRun';

export interface FlowFolderMenuState extends MenuAnchor {
  name: string;
  flowIds: string[];
}

interface FlowFolderMenuProps {
  menu: FlowFolderMenuState | null;
  anyOff: boolean;
  anyOn: boolean;
  run: FlowFolderRunState | null;
  onClose: () => void;
  onRunFolder: (name: string) => void;
  onStopFolderRun: (name: string) => void;
  onRename: (name: string) => void;
  onSetEnabled: (flowIds: string[], enabled: boolean) => void;
  onDelete: (name: string) => void;
  t: (key: string) => string;
}

export const FlowFolderMenu: React.FC<FlowFolderMenuProps> = ({
  menu: opened, anyOff, anyOn, run, onClose, onRunFolder, onStopFolderRun, onRename, onSetEnabled, onDelete, t,
}) => {
  const menu = useLastOpened(opened);
  if (!menu) return null;
  return (
    <ContextMenuPortal position={opened} onClose={onClose} title={menu.name}>
      {run ? (
        <Menu.Item leftSection={<Square size={13} />} onClick={() => { onClose(); onStopFolderRun(menu.name); }}>
          {fillTemplate(t('flow.folder.run.stop'), { done: String(run.done), total: String(run.flowIds.length) })}
        </Menu.Item>
      ) : (
        <Menu.Item leftSection={<Play size={13} />} disabled={menu.flowIds.length === 0} onClick={() => { onClose(); onRunFolder(menu.name); }}>
          {t('flow.folder.runAll')}
        </Menu.Item>
      )}
      <Menu.Divider />
      <Menu.Item leftSection={<Pencil size={13} />} onClick={() => { onClose(); onRename(menu.name); }}>
        {t('sidebar.folder.rename')}
      </Menu.Item>
      <Menu.Item leftSection={<Power size={13} />} disabled={!anyOff} onClick={() => { onClose(); onSetEnabled(menu.flowIds, true); }}>
        {t('flow.folder.enableAll')}
      </Menu.Item>
      <Menu.Item leftSection={<PowerOff size={13} />} disabled={!anyOn} onClick={() => { onClose(); onSetEnabled(menu.flowIds, false); }}>
        {t('flow.folder.disableAll')}
      </Menu.Item>
      <Menu.Divider />
      <DangerMenuItem leftSection={<Trash size={13} />} onClick={() => { onClose(); onDelete(menu.name); }}>
        {t('flow.folder.delete')}
      </DangerMenuItem>
    </ContextMenuPortal>
  );
};
