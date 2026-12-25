import React, { useEffect, useState } from 'react';
import { Menu } from '../AppMenu';
import { useAppStore } from '../../store/appStore';
import { useI18nStore } from '../../store/i18nStore';
import { loginRequiredProviderForUrl } from '../../../../shared/types';
import {
  thinkingControl,
  thinkingLevelLabel,
  thinkingPillLabel,
  type ThinkingControl,
  type ThinkingLevelProvider,
  type ThinkingProvider,
} from '../../config/thinkingControl';
import { ComposerPill } from './ComposerPill';
import { composerMenuPosition, type MenuDirection } from './composerMenuDirection';
import { chooseGeminiModel } from './GeminiModelMenu';
import { chooseClaudeModel } from './ClaudeModelMenu';
import { chooseChatgptModel } from './ChatgptModelMenu';

const MENU_Z = 20;

export function setThinking(provider: ThinkingProvider, on: boolean): void {
  if (provider === 'gemini') chooseGeminiModel({ extendedThinking: on });
  else if (provider === 'claude') chooseClaudeModel({ thinking: on });
  else chooseChatgptModel({ thinking: on });
}

export function setThinkingLevel(provider: ThinkingLevelProvider, id: string): void {
  if (provider === 'claude') chooseClaudeModel({ effort: id });
  else chooseChatgptModel({ effort: id });
}

export function useThinkingControl(url: string): ThinkingControl {
  const gemini = useAppStore((s) => s.geminiModels);
  const claude = useAppStore((s) => s.claudeModels);
  const chatgpt = useAppStore((s) => s.chatgptModels);
  const signedOut = useAppStore((s) => {
    const provider = loginRequiredProviderForUrl(url);
    return provider !== null && s.accountStatuses[provider] === false;
  });
  return thinkingControl(url, { gemini, claude, chatgpt, signedOut });
}

export const ThinkingPill: React.FC<{ url: string; menuDirection: MenuDirection }> = ({ url, menuDirection }) => {
  const t = useI18nStore((s) => s.t);
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [url]);

  const control = useThinkingControl(url);
  const label = thinkingPillLabel(control, t);

  if (control.kind === 'none') return null;
  if (control.kind === 'toggle') {
    return (
      <ComposerPill
        label={label}
        chevron={false}
        open={false}
        aria-pressed={control.on}
        onClick={() => setThinking(control.provider, !control.on)}
      />
    );
  }

  const { provider } = control;
  return (
    <Menu
      opened={open}
      onChange={setOpen}
      position={composerMenuPosition(menuDirection, 'end')}
      offset={6}
      withinPortal
      zIndex={MENU_Z}
      styles={{
        dropdown: {
          background: 'var(--mantine-color-default)',
          borderColor: 'var(--mantine-color-default-border)',
          minWidth: 160,
        },
        item: { fontSize: 'var(--font-size-md)' },
      }}
    >
      <Menu.Target>
        <ComposerPill
          label={label}
          open={open}
          onClick={() => setOpen((current) => !current)}
        />
      </Menu.Target>
      <Menu.Dropdown>
        {control.toggle && (
          <>
            <Menu.CheckboxItem
              checked={control.toggle.on}
              onChange={(checked) => setThinking(provider, checked)}
            >
              {t('chat.thinkingMode.label')}
            </Menu.CheckboxItem>
            <Menu.Divider />
          </>
        )}
        <Menu.Label>{t('chat.thinkingMode.effort')}</Menu.Label>
        <Menu.RadioGroup value={control.level} onChange={(id) => setThinkingLevel(provider, id)}>
          {control.levels.map((level) => (
            <Menu.RadioItem key={level.id} value={level.id} closeMenuOnClick>
              {thinkingLevelLabel(provider, level, t)}
            </Menu.RadioItem>
          ))}
        </Menu.RadioGroup>
      </Menu.Dropdown>
    </Menu>
  );
};
