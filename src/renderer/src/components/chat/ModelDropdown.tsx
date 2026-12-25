import React, { useState } from 'react';
import { Menu } from '../AppMenu';
import type { ModelOption } from '../../config/models';
import { findModelOption } from '../../config/models';
import { MODEL_MENU_MIDDLEWARES } from '../../config/modelMenuSizing';
import { useProviderModels } from '../../hooks/useProviderModels';
import { useAppStore } from '../../store/appStore';
import { useI18nStore } from '../../store/i18nStore';
import { PROVIDER_URLS } from '../../../../shared/types';
import { selectedGeminiModel } from '../../../../shared/geminiModels';
import { selectedClaudeModel } from '../../../../shared/claudeModels';
import { ComposerPill } from './ComposerPill';
import { TooltipTarget } from '../TooltipTarget';
import { GeminiModelSummary } from './GeminiModelMenu';
import { PerplexityModelSummary } from './PerplexityModelMenu';
import { selectedPerplexityModel } from '../../../../shared/perplexityModels';
import { ClaudeModelSummary } from './ClaudeModelMenu';
import { ChatgptModelSummary, chatgptSummaryText } from './ChatgptModelMenu';
import { ModelMenuItems } from './ModelMenuItems';
import { composerMenuPosition, type MenuDirection } from './composerMenuDirection';

const DEFAULT_MENU_Z = 20;

interface ModelDropdownProps {
  value: string;
  onChange: (url: string) => void;
  disabled?: boolean;
  menuDirection?: MenuDirection;
  zIndex?: number;
  menuAlign?: 'start' | 'end';
  tooltipLabel?: string;
  chip?: boolean;
  groupNames?: boolean;
  renderTrigger?: (ctx: {
    open: boolean;
    current: ModelOption;
    toggle: () => void;
    disabled: boolean;
  }) => React.ReactNode;
}

export const ModelDropdown: React.FC<ModelDropdownProps> = ({
  value,
  onChange,
  disabled = false,
  menuDirection = 'up',
  menuAlign = 'end',
  zIndex = DEFAULT_MENU_Z,
  tooltipLabel,
  chip = false,
  groupNames,
  renderTrigger,
}) => {
  const t = useI18nStore((s) => s.t);
  const [open, setOpen] = useState(false);
  const { extraModels } = useProviderModels(value);
  const geminiModels = useAppStore((s) => s.geminiModels);
  const claudeModels = useAppStore((s) => s.claudeModels);
  const chatgptModels = useAppStore((s) => s.chatgptModels);
  const perplexityModels = useAppStore((s) => s.perplexityModels);
  const current = findModelOption(value, extraModels);
  const CurrentIcon = current.icon;
  const toggle = () => {
    if (disabled) return;
    setOpen((prev) => !prev);
  };

  const geminiModel = current.url === PROVIDER_URLS.gemini ? selectedGeminiModel(geminiModels) : null;
  const claudeModel = current.url === PROVIDER_URLS.claude ? selectedClaudeModel(claudeModels) : null;
  const chatgptText = current.url === PROVIDER_URLS.chatgpt ? chatgptSummaryText(chatgptModels) : null;
  const perplexityModel = current.url === PROVIDER_URLS.perplexity ? selectedPerplexityModel(perplexityModels) : null;
  const summary = geminiModel && geminiModels
    ? <GeminiModelSummary state={geminiModels} />
    : claudeModel && claudeModels
      ? <ClaudeModelSummary state={claudeModels} />
      : chatgptText && chatgptModels
        ? <ChatgptModelSummary state={chatgptModels} />
        : perplexityModel && perplexityModels ? <PerplexityModelSummary state={perplexityModels} /> : null;
  const subLabel = geminiModel?.label ?? claudeModel?.label ?? chatgptText ?? perplexityModel?.label;
  const defaultTrigger = (
    <ComposerPill
      tone={chip ? 'chip' : 'strong'}
      chevron={!chip}
      icon={chip ? null : <CurrentIcon size={14} />}
      label={summary ? <>{current.label}{summary}</> : current.label}
      ariaLabel={subLabel ? `${current.label} ${subLabel}` : current.label}
      open={open}
      disabled={disabled}
      onClick={toggle}
    />
  );

  return (
    <Menu
      opened={open}
      onChange={setOpen}
      position={composerMenuPosition(menuDirection, menuAlign)}
      offset={6}
      withinPortal
      zIndex={zIndex}
      middlewares={MODEL_MENU_MIDDLEWARES}
      styles={{
        dropdown: {
          background: 'var(--mantine-color-default)',
          borderColor: 'var(--mantine-color-default-border)',
          minWidth: 180,
          overflowY: 'auto',
        },
        item: {
          fontSize: 'var(--font-size-md)',
        },
      }}
    >
      <Menu.Target>
        {renderTrigger
          ? renderTrigger({ open, current, toggle, disabled })
          : tooltipLabel
            ? (
              <TooltipTarget label={tooltipLabel} position="top" disabled={open}>
                {defaultTrigger}
              </TooltipTarget>
            )
            : defaultTrigger}
      </Menu.Target>

      <Menu.Dropdown title={t('chat.command.model.description')}>
        <ModelMenuItems value={value} onChange={onChange} groupNames={groupNames} />
      </Menu.Dropdown>
    </Menu>
  );
};
