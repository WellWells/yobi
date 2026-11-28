import React, { useRef } from 'react';
import { Box, Group, Text } from '@mantine/core';
import { MessageSquare, Workflow } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/appStore';
import type { MainView } from '../store/appStore';
import { useI18nStore } from '../store/i18nStore';
import { useUpdateStore } from '../store/useUpdateStore';
import { useSecretHealthStore } from '../store/secretHealthStore';
import { useFlowStore } from '../store/useFlowStore';
import { useFlowIssues } from '../hooks/useFlowIssues';
import { hasAnyFlowIssue } from '../../../shared/flowIssues';
import { AppSegmentedControl } from './AppSegmentedControl';
import { SIDEBAR_ICON, ToolbarIconButton } from './PanelToolbar';
import { SettingsMenu } from './SettingsMenu';

/*
 * Moving between the views, as ChatGPT's, Claude's, Gemini's and Perplexity's sidebars do, so the
 * title bar does not list them (there is no title bar band at all, see `TitleBar`): the two views
 * with a sidebar switch at its top (Chat | Flow, as Claude's chat/code switch), Settings is the menu
 * button at its foot, and Logs and About are pages of Settings. Settings is a dialog over the view it was
 * opened from (`SettingsDialog`), closed by its ✕ or Escape. Alt+1…5 still reach all five.
 */

type AlertTone = 'error' | 'warning';

/*
 * The open sidebar's parts, measured, so its folded rail (`SidebarRail`) puts each button where the
 * open sidebar has the same thing: folding only hides the words.
 */
/** Where every sidebar row starts: rows, the switch, the main action and the Settings row. */
export const SIDEBAR_EDGE = 6;
/** The Chat | Flow switch's height (Mantine's xs segmented control, measured at a 16px root). */
export const VIEW_SWITCH_HEIGHT = 33.5;
/** The space under the switch, above the main action. */
export const VIEW_SWITCH_GAP = 8;
/** The Settings row at the sidebar's foot: a rule above it, 8px either side of its 30px row. */
export const SIDEBAR_FOOT_STYLE = { borderTop: '1px solid var(--mantine-color-default-border)', flexShrink: 0 } as const;

/**
 * What the 設定 row has to say from inside Chat or Flow, the one cue a user sitting there gets:
 * a secret that no longer decrypts (a dead bot token is breaking things now) outranks an update.
 */
export function useSettingsAlert(): AlertTone | null {
  const secretsBroken = useSecretHealthStore((s) => s.failures.length > 0);
  const hasUpdate = useUpdateStore((s) => s.hasUpdate);
  if (secretsBroken) return 'error';
  return hasUpdate ? 'warning' : null;
}

/** A status dot beside a nav entry's name: no words, so the entry's text stays its name. */
export const AlertDot: React.FC<{ tone: AlertTone }> = ({ tone }) => (
  <Box w={6} h={6} bg={`var(--mantine-color-${tone})`} style={{ borderRadius: '50%', flexShrink: 0 }} aria-hidden />
);

function SwitchLabel({ icon: Icon, label, alert }: { icon: React.ComponentType<{ size?: number }>; label: string; alert?: AlertTone }) {
  return (
    <Group gap={6} justify="center" wrap="nowrap">
      <Icon size={SIDEBAR_ICON} />
      <Text component="span" fz="inherit" truncate>{label}</Text>
      {alert && <AlertDot tone={alert} />}
    </Group>
  );
}

/**
 * The 聊天｜流程 switch under a sidebar's top row, above its main action (`SidebarTop`). A flow
 * that would answer nothing (a clashing bot command, an unfilled required setting) marks 流程 while
 * the user sits in Chat.
 */
export const ViewSwitch: React.FC = () => {
  // Only which of the two is chosen: opening Settings over either must not redraw the switch.
  const { onFlow, setView } = useAppStore(useShallow((s) => ({ onFlow: s.currentView === 'flow', setView: s.setView })));
  const t = useI18nStore((s) => s.t);
  const flowBroken = hasAnyFlowIssue(useFlowIssues());
  const backToFlowHome = useRef(false);
  const value: MainView = onFlow ? 'flow' : 'chat';
  return (
    <Box px={SIDEBAR_EDGE} pb={VIEW_SWITCH_GAP} style={{ flexShrink: 0 }}>
      <AppSegmentedControl
        size="xs"
        quiet
        value={value}
        onChange={(next) => { if (next === 'chat' || next === 'flow') setView(next); }}
        options={[
          { value: 'chat', label: <SwitchLabel icon={MessageSquare} label={t('nav.chat')} /> },
          {
            value: 'flow',
            // Clicking 流程 again from inside the flow page closes the open flow, back to the flow
            // home (as Claude's 排程任務 does). The control fires no change for the chosen segment,
            // so this rides on the label's own click; unsaved edits stay in the store. Which view
            // it was is read at mousedown: by the click, the switch to Flow may already have run.
            label: (
              <Box
                onMouseDown={() => { backToFlowHome.current = useAppStore.getState().currentView === 'flow'; }}
                onClick={() => {
                  if (backToFlowHome.current) useFlowStore.getState().selectFlow(null);
                  backToFlowHome.current = false;
                }}
              >
                <SwitchLabel icon={Workflow} label={t('nav.flow')} alert={flowBroken && value !== 'flow' ? 'warning' : undefined} />
              </Box>
            ),
          },
        ]}
      />
    </Box>
  );
};

/**
 * The row at the foot of the chat and flow sidebars: Settings with a ⇅, opening the menu of Settings,
 * appearance, language, help and About (`SettingsMenu`). Its dot marks what the menu leads with.
 */
export const SettingsFooter: React.FC = () => {
  const alert = useSettingsAlert();
  return (
    <Box px={SIDEBAR_EDGE} py={8} style={SIDEBAR_FOOT_STYLE}>
      <SettingsMenu variant="row" alertDot={alert ? <AlertDot tone={alert} /> : undefined} />
    </Box>
  );
};

/**
 * A folded sidebar's way to the other view with a sidebar (Flow from Chat's rail, Chat from
 * Flow's), where the open sidebar has its Chat | Flow switch. The flows' own mark, the one their slash
 * commands wear (FLOW_COMMAND_ICON); the switch's chat mark for the way back to Chat.
 */
export const RailViewButton: React.FC<{ to: 'chat' | 'flow' }> = ({ to }) => {
  const setView = useAppStore((s) => s.setView);
  const t = useI18nStore((s) => s.t);
  return to === 'flow'
    ? <ToolbarIconButton icon={Workflow} label={t('nav.flow')} onClick={() => setView('flow')} />
    : <ToolbarIconButton icon={MessageSquare} label={t('nav.chat')} onClick={() => setView('chat')} />;
};

/** A folded sidebar's Settings, where the open sidebar has its Settings row: the same menu and the same cue. */
export const RailSettings: React.FC = () => {
  const alert = useSettingsAlert();
  return (
    <Box pos="relative">
      <SettingsMenu variant="rail" />
      {alert && (
        <Box pos="absolute" top={5} right={5} style={{ pointerEvents: 'none' }}>
          <AlertDot tone={alert} />
        </Box>
      )}
    </Box>
  );
};
