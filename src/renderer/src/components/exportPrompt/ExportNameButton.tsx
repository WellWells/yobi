import React, { Fragment, useState } from 'react';
import { ActionIcon } from '@mantine/core';
import { Menu } from '../AppMenu';
import { Check, Sparkles } from 'lucide-react';
import { TooltipTarget } from '../TooltipTarget';
import { getByokTypeIcon, getModelIconByUrl } from '../../config/models';
import type { ExportNameModel, ExportNaming } from '../../../../shared/types';

const MENU_EDGE_GAP = 8;

interface Props {
  naming: ExportNaming;
  label: string;
  menuLabel: string;
  busy: boolean;
  onPick: (providerUrl: string) => void;
}

function iconOf(model: ExportNameModel): React.ComponentType<{ size?: number }> {
  return model.byokType ? getByokTypeIcon(model.byokType) : getModelIconByUrl(model.url);
}

export const ExportNameButton: React.FC<Props> = ({ naming, label, menuLabel, busy, onPick }) => {
  const [opened, setOpened] = useState(false);
  return (
    <Menu
      position="bottom-end"
      offset={6}
      withinPortal
      disabled={busy}
      opened={opened}
      onChange={setOpened}
      middlewares={{ flip: { fallbackStrategy: 'bestFit' }, size: { padding: MENU_EDGE_GAP } }}
    >
      <Menu.Target>
        <TooltipTarget label={label} disabled={busy || opened}>
          <ActionIcon variant="default" size="input-sm" aria-label={label} loading={busy}>
            <Sparkles size={16} />
          </ActionIcon>
        </TooltipTarget>
      </Menu.Target>

      <Menu.Dropdown
        style={{ overflowY: 'auto' }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') event.stopPropagation();
        }}
      >
        <Menu.Label>{menuLabel}</Menu.Label>
        {naming.sections.map((section) => (
          <Fragment key={section.label ?? 'providers'}>
            {section.label && <Menu.Label>{section.label}</Menu.Label>}
            {section.models.map((model) => {
              const Icon = iconOf(model);
              const selected = model.url === naming.modelUrl;
              return (
                <Menu.Item
                  key={model.url}
                  leftSection={<Icon size={15} />}
                  rightSection={selected ? <Check size={13} color="var(--mantine-color-accent-text)" /> : null}
                  onClick={() => onPick(model.url)}
                >
                  {model.label}
                </Menu.Item>
              );
            })}
          </Fragment>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
};
